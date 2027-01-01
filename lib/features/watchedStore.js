// What has been played, per viewer and per video.
//
//   watched:<email>    hash, video id -> bitmask of slices played
//   retention:<guid>   hash, slice -> how many viewers reached it (no emails)
//
// `watched:` is per-viewer data: lib/viewerData.js deletes it with the person.
// The counts in `retention:` stay — they name nobody. Staff are left out of the
// counts, as they preview videos for reasons other than watching them.
import { db, k, progressOf } from '../portal';
import { SLICES, cleanSlices, isFinished, maskOf } from './watched';

export const watchedKey = (email) => k(`watched:${email}`);
const retentionKey = (guid) => k(`retention:${guid}`);

// One script so that a slice reported twice at once is counted once. Lua 5.1
// has no bit operators, hence the arithmetic.
export const PLAY_SCRIPT = `
local mask = tonumber(redis.call("HGET", KEYS[1], ARGV[1]) or "0") or 0
local added = 0
for i = 3, #ARGV do
  local bit = 2 ^ tonumber(ARGV[i])
  if math.floor(mask / bit) % 2 == 0 then
    mask = mask + bit
    added = added + 1
    if ARGV[2] == "1" then redis.call("HINCRBY", KEYS[2], ARGV[i], 1) end
  end
end
if added > 0 then redis.call("HSET", KEYS[1], ARGV[1], string.format("%d", mask)) end
return mask
`;

export async function recordPlayed(email, guid, slices, { count = true } = {}) {
  const clean = cleanSlices(slices);
  if (!clean.length) return 0;
  const mask = await db().eval(
    PLAY_SCRIPT,
    [watchedKey(email), retentionKey(guid)],
    [guid, count ? '1' : '0', ...clean.map(String)]
  );
  return Number(mask) || maskOf(clean);
}

// Everything known about one viewer's watching: { masks, progress, finished }.
export async function watchingOf(email) {
  const [masks, progress] = await Promise.all([db().hgetall(watchedKey(email)), progressOf(email)]);
  const byGuid = masks || {};
  return {
    masks: byGuid,
    progress,
    finished: (guid) => isFinished(byGuid[guid], progress[guid]),
  };
}

// 20 counts: how many viewers played each slice.
export async function retentionOf(guid) {
  const raw = (await db().hgetall(retentionKey(guid))) || {};
  return Array.from({ length: SLICES }, (_, i) => Number(raw[i]) || 0);
}

export const forgetRetention = (guid) => db().del(retentionKey(guid));
