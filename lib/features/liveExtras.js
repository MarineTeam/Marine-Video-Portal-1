// What surrounds a live event: reminders, a calendar entry, and its chat.
//
//   live_remind:<id>     set of emails that asked to be reminded
//   live_reminded:<id>   set of emails that have been
//   livechat:<id>        list of JSON { id, email, name, text, at }
//
// All three expire a month after they were last written to.
import { createHash } from 'node:crypto';
import { db, k, rawDb, staffCtxForEmail } from '../portal';
import { cleanBlock, newId, parseRecord } from './util';
import { listEvents } from './liveStore';

const KEEP = 30 * 24 * 3600;
const MAX_CHAT = 500;
const SHOWN = 100;
const remindKey = (id) => k(`live_remind:${id}`);
const remindedKey = (id) => k(`live_reminded:${id}`);
const chatKey = (id) => k(`livechat:${id}`);

export async function setReminder(id, email, on, startsAt) {
  if (!on) return db().srem(remindKey(id), email);
  await db().sadd(remindKey(id), email);
  const until = Math.ceil((Date.parse(startsAt) - Date.now()) / 1000);
  return db().expire(remindKey(id), Math.max(0, until) + KEEP);
}
export const hasReminder = async (id, email) => Number(await db().sismember(remindKey(id), email)) === 1;
export const reminderEmails = async (id) => ((await db().smembers(remindKey(id))) || []).map(String);
// True for the first caller only, so nobody is reminded twice.
export async function claimReminder(id, email) {
  const first = Number(await db().sadd(remindedKey(id), email)) === 1;
  await db().expire(remindedKey(id), KEEP);
  return first;
}
export const releaseReminder = (id, email) => db().srem(remindedKey(id), email);

// Read and written by the client that does not interpret values: taking one
// message out means naming it byte for byte.
export async function chatIn(id, count = SHOWN) {
  return ((await rawDb().lrange(chatKey(id), -count, -1)) || [])
    .map((raw) => ({ raw, message: parseRecord(raw) }))
    .filter(({ message }) => typeof message?.text === 'string');
}
export async function say(id, { email, name, text }, now = Date.now()) {
  const clean = cleanBlock(text, 300);
  if (!clean) return null;
  const message = { id: newId('m', now), email, name, text: clean, at: now };
  await rawDb().rpush(chatKey(id), JSON.stringify(message));
  await rawDb().ltrim(chatKey(id), -MAX_CHAT, -1);
  await rawDb().expire(chatKey(id), KEEP);
  return message;
}
export async function unsay(id, messageId) {
  const found = (await chatIn(id, MAX_CHAT)).find(({ message }) => message.id === messageId);
  if (!found) return null;
  await rawDb().lrem(chatKey(id), 1, found.raw);
  return found.message;
}

// Whether this person may take out what others said, and run the questions.
export async function moderates(ctx) {
  if (!ctx.staff) return false;
  const staff = await staffCtxForEmail(ctx.email);
  return !staff.scoped && staff.can('commentsManage');
}

export const forgetChat = (id) => db().del(chatKey(id));
export async function forgetChatBy(id, email) {
  for (const { raw, message } of await chatIn(id, MAX_CHAT)) {
    if (message.email === email) await rawDb().lrem(chatKey(id), 1, raw);
  }
}
export const forgetEvent = (id) => db().del(remindKey(id), remindedKey(id), chatKey(id));
export async function forgetLiveMember(email) {
  for (const event of await listEvents()) {
    await db().srem(remindKey(event.id), email);
    await db().srem(remindedKey(event.id), email);
    await forgetChatBy(event.id, email);
  }
}

// --- The calendar entry -----------------------------------------------------

const stamp = (at) => new Date(at).toISOString().replace(/[-:]|\.\d{3}/g, '');
const escapeText = (value) =>
  String(value).replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\r?\n/g, '\\n');
// Lines over 75 bytes are continued on the next, after a space (RFC 5545).
function fold(line) {
  const out = [];
  let now = '';
  for (const char of line) {
    if (Buffer.byteLength(now + char) > (out.length ? 74 : 75)) {
      out.push(now);
      now = '';
    }
    now += char;
  }
  return [...out, now].join('\r\n ');
}

// The stream's own address is not in it: a calendar entry gets forwarded.
export function calendarFile(event, { site, url }, now = Date.now()) {
  const end = event.endsAt || new Date(Date.parse(event.startsAt) + 3600000).toISOString();
  return [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Video portal//Live events//EN',
    'BEGIN:VEVENT',
    `UID:${event.id}-${createHash('sha256').update(url).digest('hex').slice(0, 12)}`,
    `DTSTAMP:${stamp(now)}`,
    `DTSTART:${stamp(event.startsAt)}`,
    `DTEND:${stamp(end)}`,
    `SUMMARY:${escapeText(event.title)}`,
    `DESCRIPTION:${escapeText([event.description, url].filter(Boolean).join('\n\n'))}`,
    `LOCATION:${escapeText(event.location || site)}`,
    `URL:${url}`,
    'BEGIN:VALARM',
    'ACTION:DISPLAY',
    `DESCRIPTION:${escapeText(event.title)}`,
    'TRIGGER:-PT15M',
    'END:VALARM',
    'END:VEVENT',
    'END:VCALENDAR',
    '',
  ]
    .map(fold)
    .join('\r\n');
}
