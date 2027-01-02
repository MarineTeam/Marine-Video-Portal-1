// A parent's children, and what they may watch.
//
//   kids:<email>           string, JSON { pin, profiles: [{ id, name, colour }] }
//   kid_progress:<email>   hash, "<profile>:<video>" -> JSON { at, length, done, when }
//   kid_videos             set of the videos staff have marked suitable
//   kid_pin:<email>        string, wrong numbers tried in the last quarter hour
//
// A child is a first name and a colour that a parent typed. No age, no account,
// and staff are not shown them.
import { randomBytes, scrypt, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';
import { db, k } from '../portal';
import { settingsOf, saveSettings } from './settings';
import { SETTLE_MS } from './kidMode';
import { cleanLine, isId, newId, parseRecord } from './util';

const derive = promisify(scrypt);
const familyKey = (email) => k(`kids:${email}`);
const progressKey = (email) => k(`kid_progress:${email}`);
const triesKey = (email) => k(`kid_pin:${email}`);
const VIDEOS = () => k('kid_videos');
const MAX_TRIES = 5;
export const MAX_PROFILES = 8;
export const COLOURS = ['#c2410c', '#15803d', '#1d4ed8', '#7e22ce', '#be185d', '#0f766e'];

// -> { on, ready }: not ready in its first minute (kidMode.js says why).
export async function familySettings(now = Date.now()) {
  const { on, since } = await settingsOf('family');
  return { on: on === true, ready: on === true && now - Number(since || 0) > SETTLE_MS };
}
export async function setFamily(on, now = Date.now()) {
  const before = await settingsOf('family');
  await saveSettings('family', { on, since: before.since || now });
}

export async function familyOf(email) {
  const family = parseRecord(await db().get(familyKey(email)));
  return { pin: typeof family?.pin === 'string' ? family.pin : '', profiles: Array.isArray(family?.profiles) ? family.profiles : [] };
}
const saveFamily = (email, family) => db().set(familyKey(email), JSON.stringify(family));

// -> { ok } or { ok: false, error }. A child left out is forgotten.
export async function saveProfiles(email, input) {
  const family = await familyOf(email);
  const profiles = [];
  for (const row of Array.isArray(input) ? input : []) {
    const name = cleanLine(row?.name, 30);
    if (!name) continue;
    const old = family.profiles.find((p) => p.id === row.id);
    profiles.push({
      id: old && !profiles.some((p) => p.id === old.id) ? old.id : newId('k'),
      name,
      colour: COLOURS.includes(row.colour) ? row.colour : COLOURS[profiles.length % COLOURS.length],
    });
  }
  if (profiles.length > MAX_PROFILES) return { ok: false, error: `There can be at most ${MAX_PROFILES} children` };
  await saveFamily(email, { ...family, profiles });
  const gone = family.profiles.filter((p) => !profiles.some((q) => q.id === p.id)).map((p) => p.id);
  if (gone.length) {
    const fields = ((await db().hkeys(progressKey(email))) || []).map(String).filter((f) => gone.includes(f.split(':')[0]));
    if (fields.length) await db().hdel(progressKey(email), ...fields);
  }
  return { ok: true };
}

export const isPin = (pin) => typeof pin === 'string' && /^\d{4,8}$/.test(pin);
export async function savePin(email, pin) {
  const salt = randomBytes(16).toString('hex');
  const hash = (await derive(pin, salt, 32)).toString('hex');
  await saveFamily(email, { ...(await familyOf(email)), pin: `${salt}:${hash}` });
}
// -> 'right', 'wrong', or 'wait' after five wrong ones. Counted before it is
// looked at, and a count that cannot be kept lets nobody through.
export async function tryPin(email, pin) {
  const tries = Number(await db().incr(triesKey(email)));
  if (tries === 1) await db().expire(triesKey(email), 900);
  if (tries > MAX_TRIES) return 'wait';
  const [salt, hash] = (await familyOf(email)).pin.split(':');
  if (!hash || !isPin(pin)) return 'wrong';
  if (!timingSafeEqual(await derive(pin, salt, 32), Buffer.from(hash, 'hex'))) return 'wrong';
  await db().del(triesKey(email));
  return 'right';
}

export const suitableVideos = async () => new Set(((await db().smembers(VIDEOS())) || []).map(String));
export const isSuitable = async (guid) => Number(await db().sismember(VIDEOS(), guid)) === 1;
export const markSuitable = (guids, on) => (on ? db().sadd(VIDEOS(), ...guids) : db().srem(VIDEOS(), ...guids));
export const forgetSuitable = (guid) => db().srem(VIDEOS(), guid);

// video id -> { at, length, done }
export async function kidProgress(email, profile) {
  const raw = (await db().hgetall(progressKey(email))) || {};
  return Object.fromEntries(
    Object.entries(raw)
      .filter(([field]) => field.startsWith(`${profile}:`))
      .map(([field, value]) => [field.slice(profile.length + 1), parseRecord(value)])
      .filter(([, value]) => value)
  );
}
export async function saveKidProgress(email, profile, guid, seconds, length, now = Date.now()) {
  const field = `${profile}:${guid}`;
  const before = parseRecord(await db().hget(progressKey(email), field));
  const done = before?.done === true || (length > 0 && seconds >= length * 0.95);
  await db().hset(progressKey(email), { [field]: JSON.stringify({ at: Math.floor(seconds), length: Math.floor(length), done, when: now }) });
}

export const isProfile = (family, id) => (isId(id) && family.profiles.find((p) => p.id === id)) || null;
export const forgetFamily = (email) => db().del(familyKey(email), progressKey(email), triesKey(email));
