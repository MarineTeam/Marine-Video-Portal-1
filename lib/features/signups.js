// Who is coming to an event, and who came.
//
//   signups:<event>    sorted set, email -> when they signed up
//   attended:<event>   hash, email -> when they were checked in
//
// Places go in the order people signed up: with 30 places, the first 30 have
// one and the rest are waiting, so someone dropping out moves everyone behind
// them up with nothing else to change, and two people can never take the last
// place at once. Both are deleted with the event.
import { createHmac, timingSafeEqual } from 'node:crypto';
import { db, k, signingSecret } from '../portal';
import { listEvents } from './liveStore';

const signupKey = (id) => k(`signups:${id}`);
const attendedKey = (id) => k(`attended:${id}`);

// In order. A plain list of emails: how many have a place is the event's say.
export const signupsFor = async (id) => ((await db().zrange(signupKey(id), 0, -1)) || []).map(String);
export async function signUp(id, email, now = Date.now()) {
  await db().zadd(signupKey(id), { nx: true }, { score: now, member: email });
}
// -> the person who now has a place because of it, or null
export async function withdraw(event, email) {
  const before = await signupsFor(event.id);
  await db().zrem(signupKey(event.id), email);
  const at = before.indexOf(email);
  return event.places && at >= 0 && at < event.places ? before[event.places] || null : null;
}
// { state: 'none' | 'going' | 'waiting', taken, waiting }
export function standing(event, signups, email) {
  const at = signups.indexOf(email);
  const taken = event.places ? Math.min(signups.length, event.places) : signups.length;
  return {
    state: at < 0 ? 'none' : event.places && at >= event.places ? 'waiting' : 'going',
    taken,
    waiting: signups.length - taken,
  };
}

export const attendedOf = async (id) => (await db().hgetall(attendedKey(id))) || {};
export const hasAttended = async (id, email) => Boolean(await db().hexists(attendedKey(id), email));
export const checkIn = (id, email, now = Date.now()) => db().hsetnx(attendedKey(id), email, new Date(now).toISOString());
export const undoCheckIn = (id, email) => db().hdel(attendedKey(id), email);

// What the poster's address carries: proof it came from this portal's poster
// for this event. Anyone who photographs the poster has it too, which is why it
// only works around the time of the event, and only signed in.
export const checkInCode = (id) =>
  signingSecret() ? createHmac('sha256', signingSecret()).update(`checkin:${id}`).digest('base64url').slice(0, 16) : null;
export function checkInCodeIs(id, given) {
  const wanted = checkInCode(id);
  if (!wanted || typeof given !== 'string' || given.length !== wanted.length) return false;
  return timingSafeEqual(Buffer.from(given.padEnd(64).slice(0, 64)), Buffer.from(wanted.padEnd(64)));
}

export const forgetSignups = (id) => db().del(signupKey(id), attendedKey(id));
export async function forgetAttendee(email) {
  for (const event of await listEvents()) {
    await db().zrem(signupKey(event.id), email);
    await db().hdel(attendedKey(event.id), email);
  }
}
