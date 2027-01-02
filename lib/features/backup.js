// Backup and restore of everything kept in Redis.
//
// Keys are walked with SCAN and copied by type, with the portal's prefix
// removed so a backup can be restored under another one. Values are read and
// written by a client that does not interpret them, and written by one script
// per key, so a key is either as it was or as the backup has it.
//
// Left out, on purpose:
//   - rate limits, locks, announcements and live chat: about now, not worth
//     keeping
//   - push subscriptions and podcast feed tokens: each is a credential for one
//     device or app, and a backup file travels
//   - transcripts: by far the largest thing here, and bunny still has them (the
//     corrections made to them ARE kept)
import { KEY_PREFIX, rawDb } from '../portal';

export const FORMAT = 'portal-backup-1';
const LEFT_OUT = /^(?!transcript_fixes$)(rl|push|feed|transcripts?|transcribe|spokenrefs|digest_sent|announced|livechat|live_reminded|ai_use|live_questions|live_polls|live_votes|live_tally|together|together_here|grouppicks|plan_sent|caption_draft|imports_busy|recordings_looked|peer_nonce|rota_reminded|meaning|meaning_index|media_job|kid_mode|kid_pin)(?![a-z])/i;
const NAME = /^[^\u0000-\u001f]{1,300}$/;
const TYPES = new Set(['string', 'hash', 'set', 'list', 'zset']);
// Vercel refuses a response over 4.5 MB and a request body over the same.
const PAGE_BYTES = 2 * 1024 * 1024;

export const isBackedUp = (name) => NAME.test(name) && !LEFT_OUT.test(name);

// One key whole: { type, ms to live, values }. Flat lists, as Redis returns them.
export const READ_SCRIPT = `
local kind = redis.call("TYPE", KEYS[1])["ok"]
local ttl = redis.call("PTTL", KEYS[1])
if kind == "string" then return {kind, ttl, {redis.call("GET", KEYS[1])}} end
if kind == "hash" then return {kind, ttl, redis.call("HGETALL", KEYS[1])} end
if kind == "set" then return {kind, ttl, redis.call("SMEMBERS", KEYS[1])} end
if kind == "list" then return {kind, ttl, redis.call("LRANGE", KEYS[1], 0, -1)} end
if kind == "zset" then return {kind, ttl, redis.call("ZRANGE", KEYS[1], 0, -1, "WITHSCORES")} end
return {kind, ttl, {}}
`;

// Replaces one key. A hash's or sorted set's values come in pairs.
export const WRITE_SCRIPT = `
local kind = ARGV[1]
local ttl = tonumber(ARGV[2])
redis.call("DEL", KEYS[1])
if kind == "string" then
  redis.call("SET", KEYS[1], ARGV[3])
elseif kind == "hash" then
  for i = 3, #ARGV, 2 do redis.call("HSET", KEYS[1], ARGV[i], ARGV[i + 1]) end
elseif kind == "set" then
  for i = 3, #ARGV do redis.call("SADD", KEYS[1], ARGV[i]) end
elseif kind == "list" then
  for i = 3, #ARGV do redis.call("RPUSH", KEYS[1], ARGV[i]) end
elseif kind == "zset" then
  for i = 3, #ARGV, 2 do redis.call("ZADD", KEYS[1], ARGV[i + 1], ARGV[i]) end
end
if ttl > 0 then redis.call("PEXPIRE", KEYS[1], ttl) end
return 1
`;

const CURSOR = /^(\d{1,20})\.(\d{1,6})$/;

// One page: { entries, next }, `next` null at the end. `token` is the SCAN
// cursor and how far into that batch of keys the last page got, since one batch
// can be more than one response may hold. SCAN may offer a key twice, which
// costs a duplicate entry and nothing else.
export async function readPage(token = '0.0', client = rawDb(), maxBytes = PAGE_BYTES) {
  const at = CURSOR.exec(token);
  if (!at) return null;
  const [next, keys] = await client.scan(at[1], { match: `${KEY_PREFIX}*`, count: 100 });
  const entries = [];
  let bytes = 0;
  for (let i = Number(at[2]); i < keys.length; i += 1) {
    const name = String(keys[i]).slice(KEY_PREFIX.length);
    if (!isBackedUp(name)) continue;
    const [type, ttl, values] = await client.eval(READ_SCRIPT, [keys[i]], []);
    if (!TYPES.has(type) || !values.length) continue;
    const entry = { name, type, ttl: Math.max(0, Number(ttl)), values: values.map(String) };
    const size = Buffer.byteLength(JSON.stringify(entry));
    if (entries.length && bytes + size > maxBytes) return { entries, next: `${at[1]}.${i}` };
    entries.push(entry);
    bytes += size;
  }
  return { entries, next: String(next) === '0' ? null : `${next}.0` };
}

// Why an entry may not be written, or ''.
export function entryProblem(entry) {
  if (!entry || typeof entry.name !== 'string' || !isBackedUp(entry.name)) return 'an unexpected key';
  if (!TYPES.has(entry.type)) return 'an unknown type';
  if (!Array.isArray(entry.values) || !entry.values.length) return 'no values';
  if (!entry.values.every((value) => typeof value === 'string')) return 'a value that is not text';
  if (['hash', 'zset'].includes(entry.type) && entry.values.length % 2) return 'an unpaired value';
  if (!Number.isFinite(entry.ttl) || entry.ttl < 0) return 'a bad expiry';
  return '';
}

// Checks every entry before writing any. Keys the backup does not mention are
// left alone. -> { ok, written } or { ok: false, error }
export async function writeEntries(entries, client = rawDb()) {
  if (!Array.isArray(entries) || !entries.length || entries.length > 1000) {
    return { ok: false, error: 'That is not part of a backup' };
  }
  for (const entry of entries) {
    const problem = entryProblem(entry);
    if (problem) return { ok: false, error: `The file holds ${problem} — nothing in this part was restored` };
  }
  for (const entry of entries) {
    await client.eval(
      WRITE_SCRIPT,
      [`${KEY_PREFIX}${entry.name}`],
      [entry.type, String(Math.round(entry.ttl)), ...entry.values]
    );
  }
  return { ok: true, written: entries.length };
}
