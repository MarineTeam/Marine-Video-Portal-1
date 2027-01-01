// A viewer's own notes on a video, each at a moment in it.
//
//   mynotes:<email>   hash, video id -> JSON list of { id, at, text, written }
//
// PRIVATE, including from staff: no route reads anyone's but the caller's, and
// lib/viewerData.js deletes them with the person.
import { db, k } from '../portal';
import { cleanBlock, newId, parseRecord } from './util';

export const MAX_NOTE = 1000;
export const MAX_NOTES_PER_VIDEO = 100;
const MAX_VIDEOS = 1000;

export const myNotesKey = (email) => k(`mynotes:${email}`);

function parseNotes(raw) {
  const list = parseRecord(raw);
  return (Array.isArray(list) ? list : [])
    .filter((note) => note && typeof note.text === 'string' && typeof note.id === 'string')
    .map((note) => ({ id: note.id, at: Number(note.at) || 0, text: note.text, written: Number(note.written) || 0 }))
    .sort((a, b) => a.at - b.at || a.written - b.written);
}

export const notesOn = async (email, guid) => parseNotes(await db().hget(myNotesKey(email), guid));

// video id -> notes, for every video with any.
export async function allNotes(email) {
  const raw = (await db().hgetall(myNotesKey(email))) || {};
  return Object.fromEntries(
    Object.entries(raw).map(([guid, value]) => [guid, parseNotes(value)]).filter(([, notes]) => notes.length)
  );
}

// -> { ok, note } or { ok: false, error }
export async function addNote(email, guid, { at, text }, now = Date.now()) {
  const clean = cleanBlock(text, MAX_NOTE);
  if (!clean) return { ok: false, error: 'Write something first' };
  const notes = await notesOn(email, guid);
  if (notes.length >= MAX_NOTES_PER_VIDEO) {
    return { ok: false, error: `You can keep ${MAX_NOTES_PER_VIDEO} notes on one video` };
  }
  if (!notes.length && Number(await db().hlen(myNotesKey(email))) >= MAX_VIDEOS) {
    return { ok: false, error: 'You have notes on too many videos — delete some first' };
  }
  const seconds = Math.floor(Number(at));
  const note = { id: newId('n', now), at: seconds > 0 ? Math.min(seconds, 360000) : 0, text: clean, written: now };
  await db().hset(myNotesKey(email), { [guid]: JSON.stringify([...notes, note]) });
  return { ok: true, note };
}

export async function deleteNote(email, guid, id) {
  const notes = await notesOn(email, guid);
  const left = notes.filter((note) => note.id !== id);
  if (left.length === notes.length) return false;
  if (left.length) await db().hset(myNotesKey(email), { [guid]: JSON.stringify(left) });
  else await db().hdel(myNotesKey(email), guid);
  return true;
}
