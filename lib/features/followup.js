// Who might be glad to hear from someone. Off until an owner turns it on, and
// while it is on everyone's own activity page says so.
//
//   known_viewers    hash, email -> when they were first on the viewer list, or
//                    'before' for everyone already there when this was turned on
//   followup_notes   hash, id -> JSON { id, about, groupId, name, by, text, at }
//   followup_done    hash, email -> when somebody was last in touch
//
// Three reasons put a person on the list: they have not visited for a month,
// they are new, or they had a place at an event and were not checked in. Staff
// who may read the viewer list see everyone. A group's leader sees their own
// group, by name only, and the notes its leaders wrote.
import { createHmac } from 'node:crypto';
import { db, k, listViewers, signingSecret } from '../portal';
import { phaseOf } from './live';
import { listEvents } from './liveStore';
import { settingsOf, saveSettings } from './settings';
import { attendedOf, signupsFor } from './signups';
import { cleanBlock, inBatches, newId, parseRecord } from './util';

const DAY = 24 * 3600 * 1000;
export const QUIET_DAYS = 30;
export const NEW_DAYS = 21;
const MISSED_DAYS = 30;
const DONE_DAYS = 14;
const KNOWN = () => k('known_viewers');
const NOTES = () => k('followup_notes');
const DONE = () => k('followup_done');

export const followUpOn = async () => (await settingsOf('followup')).on === true;
export async function setFollowUp(on, now = Date.now()) {
  if (on) await noticeViewers(now, 'before');
  await saveSettings('followup', { on });
}

// Remembers when each person first appeared. Only the first answer counts.
export async function noticeViewers(now = Date.now(), as = new Date(now).toISOString()) {
  const viewers = await listViewers();
  const known = (await db().hgetall(KNOWN())) || {};
  const fresh = viewers.filter((v) => !Object.hasOwn(known, v.email));
  await inBatches(fresh, 10, (v) => db().hsetnx(KNOWN(), v.email, as === 'before' && v.addedAt ? v.addedAt : as));
  return viewers;
}

// email -> titles of recent events they had a place at and did not come to. An
// event nobody was checked in at says nothing about anyone.
async function missedBy(now) {
  const out = {};
  const events = (await listEvents()).filter(
    (e) => e.signup && phaseOf(e, now) === 'over' && now - Date.parse(e.startsAt) < MISSED_DAYS * DAY
  );
  for (const event of events) {
    const [came, signed] = await Promise.all([attendedOf(event.id), signupsFor(event.id)]);
    if (!Object.keys(came).length) continue;
    for (const email of event.places ? signed.slice(0, event.places) : signed) {
      if (!Object.hasOwn(came, email)) (out[email] = out[email] || []).push(event.title);
    }
  }
  return out;
}

// -> [{ email, reasons: [{ kind, days? , event? }], doneAt, lastSeen }], the longest silent first.
export async function followUpList({ only = null, now = Date.now() } = {}) {
  const viewers = (await noticeViewers(now)).filter((v) => !only || only.includes(v.email));
  const [known, done, missed] = await Promise.all([db().hgetall(KNOWN()), db().hgetall(DONE()), missedBy(now)]);
  const ago = (iso) => (iso ? Math.floor((now - Date.parse(iso)) / DAY) : null);
  return viewers
    .map((v) => {
      const since = ago(v.lastSeen);
      const first = known?.[v.email];
      const age = first && first !== 'before' ? ago(first) : null;
      const reasons = [];
      if (age !== null && age <= NEW_DAYS) reasons.push({ kind: 'new', days: age });
      // Never seen counts once they have had a month to come.
      if (since === null ? age === null || age > QUIET_DAYS : since > QUIET_DAYS) reasons.push({ kind: 'quiet', days: since });
      for (const event of missed[v.email] || []) reasons.push({ kind: 'missed', event });
      return { email: v.email, lastSeen: v.lastSeen, doneAt: done?.[v.email] || null, reasons };
    })
    .filter((row) => row.reasons.length)
    .sort((a, b) => (b.reasons.find((r) => r.kind === 'quiet')?.days ?? -1) - (a.reasons.find((r) => r.kind === 'quiet')?.days ?? -1));
}
export const isDone = (row, now = Date.now()) => Boolean(row.doneAt) && now - Date.parse(row.doneAt) < DONE_DAYS * DAY;
export const markDone = (email, on, now = Date.now()) =>
  on ? db().hset(DONE(), { [email]: new Date(now).toISOString() }) : db().hdel(DONE(), email);

// Oldest first.
export async function listNotes() {
  return Object.values((await db().hgetall(NOTES())) || {})
    .map(parseRecord)
    .filter((n) => typeof n?.about === 'string' && typeof n.text === 'string')
    .sort((a, b) => a.at - b.at);
}
export async function addNote({ about, groupId, name, by, text }, now = Date.now()) {
  const clean = cleanBlock(text, 2000);
  if (!clean) return false;
  const note = { id: newId('n', now), about, groupId, name, by, text: clean, at: now };
  await db().hset(NOTES(), { [note.id]: JSON.stringify(note) });
  return true;
}
export const dropNote = (id) => db().hdel(NOTES(), id);

// Stands for one person in one group's list, so that a leader's browser never
// holds an address.
export const personToken = (groupId, email) =>
  createHmac('sha256', signingSecret()).update(`follow-up:${groupId}:${email}`).digest('base64url').slice(0, 20);

export async function forgetFollowUp(email) {
  await db().hdel(KNOWN(), email);
  await db().hdel(DONE(), email);
  for (const note of await listNotes()) if (note.about === email) await dropNote(note.id);
}
export async function forgetGroupNotes(groupId) {
  for (const note of await listNotes()) if (note.groupId === groupId) await dropNote(note.id);
}
