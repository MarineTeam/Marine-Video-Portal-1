//   live   hash, event id -> JSON { id, title, description, startsAt, endsAt, location, embedUrl,
//     groupIds, chat, questions, signup, places, record, recordingId }
import { db, k } from '../portal';
import { MAX_EVENTS, parseEvent } from './live';
import { newId } from './util';

const KEY = () => k('live');

export async function listEvents() {
  const raw = (await db().hgetall(KEY())) || {};
  return Object.values(raw)
    .map(parseEvent)
    .filter(Boolean)
    .sort((a, b) => a.startsAt.localeCompare(b.startsAt));
}

export async function saveEvent(fields, id = null) {
  if (id && !(await db().hget(KEY(), id))) return { ok: false, error: 'That event no longer exists' };
  if (!id && Number(await db().hlen(KEY())) >= MAX_EVENTS) {
    return { ok: false, error: `There can be at most ${MAX_EVENTS} events; delete an old one first` };
  }
  const event = { id: id || newId('l'), ...fields };
  await db().hset(KEY(), { [event.id]: JSON.stringify(event) });
  return { ok: true, event };
}

export const getEvent = async (id) => parseEvent(await db().hget(KEY(), id));

export async function dropRecording(guid) {
  for (const event of await listEvents()) {
    if (event.recordingId === guid) await db().hset(KEY(), { [event.id]: JSON.stringify({ ...event, recordingId: null }) });
  }
}

export async function setRecording(id, guid) {
  const event = await getEvent(id);
  if (event && !event.recordingId) await db().hset(KEY(), { [id]: JSON.stringify({ ...event, recordingId: guid }) });
}

export const deleteEvent = (id) => db().hdel(KEY(), id);
