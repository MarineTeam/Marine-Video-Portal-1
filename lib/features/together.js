// A group watching one video at the same time.
//
//   together:<group>        string, JSON { video, host, hostName, playing, seconds, at }
//   together_here:<group>   sorted set, name -> when last heard from
//
// Whoever starts it leads: their player says where it is, and the others follow
// (components/features/Together.js). Everything expires by itself a while after
// it is last touched. The chat is the live events' one, under its own id.
import { db, k } from '../portal';
import { forgetChat, forgetChatBy } from './liveExtras';
import { isGuid, parseRecord } from './util';

const KEEP = 3 * 3600;
const HERE_MS = 20000;
const roomKey = (groupId) => k(`together:${groupId}`);
const hereKey = (groupId) => k(`together_here:${groupId}`);
export const roomChat = (groupId) => `together.${groupId}`;

export async function roomOf(groupId) {
  const room = parseRecord(await db().get(roomKey(groupId)));
  return isGuid(room?.video) && typeof room.host === 'string' ? room : null;
}
const write = (groupId, room) => db().set(roomKey(groupId), JSON.stringify(room), { ex: KEEP });

const position = (value) => Math.min(Math.max(0, Number(value) || 0), 360000);
// Where the leader is now: what they last said, plus the time since.
export const placeIn = (room, now = Date.now()) =>
  room.seconds + (room.playing ? Math.min(Math.max(0, now - room.at), HERE_MS) / 1000 : 0);
// A leader who has gone quiet is no longer leading. Longer while paused: a
// browser slows the timers of a page nobody is looking at.
export const isStale = (room, now = Date.now()) => now - room.at > (room.playing ? HERE_MS : 90000);

export async function openRoom(groupId, { video, host, hostName }, now = Date.now()) {
  await forgetChat(roomChat(groupId));
  await db().del(hereKey(groupId));
  const room = { video, host, hostName, playing: false, seconds: 0, at: now };
  await write(groupId, room);
  return room;
}
export const lead = (groupId, room, { playing, seconds }, now = Date.now()) =>
  write(groupId, { ...room, playing: playing === true, seconds: position(seconds), at: now });
export async function closeRoom(groupId) {
  await db().del(roomKey(groupId), hereKey(groupId));
  await forgetChat(roomChat(groupId));
}

// Notes that someone is here; answers who else is.
export async function arrive(groupId, name, now = Date.now()) {
  await db().zadd(hereKey(groupId), { score: now, member: name });
  await db().zremrangebyscore(hereKey(groupId), 0, now - HERE_MS);
  await db().expire(hereKey(groupId), KEEP);
  return ((await db().zrange(hereKey(groupId), 0, 99)) || []).map(String).sort((a, b) => a.localeCompare(b));
}

// What a removed viewer said, and anything they were leading.
export async function forgetTogether(email, groupIds) {
  for (const groupId of groupIds) {
    if ((await roomOf(groupId))?.host === email) await closeRoom(groupId);
    else await forgetChatBy(roomChat(groupId), email);
  }
}
