// Small helpers shared by the feature modules. Pure; safe in the browser.

// Control characters (keeping newlines), zero-width characters and bidi
// overrides: text that would render differently from how it reads.
const INVISIBLE = /[\u0000-\u0009\u000b-\u001f\u007f\u200b-\u200f\u202a-\u202e\u2066-\u2069\ufeff]/g;

// One line of admin- or viewer-typed text, or '' when there is nothing in it.
export function cleanLine(raw, max) {
  if (typeof raw !== 'string') return '';
  return raw.replace(INVISIBLE, '').replace(/\s+/g, ' ').trim().slice(0, max).trim();
}

// Several lines. Breaks kept, runs of blank lines collapsed.
export function cleanBlock(raw, max) {
  if (typeof raw !== 'string') return '';
  return raw
    .replace(/\r\n?/g, '\n')
    .replace(INVISIBLE, '')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
    .slice(0, max)
    .trim();
}

const GUID = /^[0-9a-f-]{10,64}$/i;
export const isGuid = (value) => typeof value === 'string' && GUID.test(value);

// Valid ids, in order, without repeats.
export function cleanGuids(list, max) {
  return [...new Set((Array.isArray(list) ? list : []).filter(isGuid))].slice(0, max);
}

// Group ids differ in shape between the portals (random ids, or a group's own
// name), so this checks only that they are short strings. Whether one exists is
// the store's business.
export function cleanGroupIds(list, max = 50) {
  return [
    ...new Set((Array.isArray(list) ? list : []).filter((id) => typeof id === 'string' && id && id.length <= 100)),
  ].slice(0, max);
}

// Letter-prefixed on purpose: the Redis client turns an all-digit string into
// a number, and an id must come back as the string it went in as.
export function newId(prefix, now = Date.now(), random = Math.random) {
  const rand = Math.floor(random() * 36 ** 6).toString(36).padStart(6, '0');
  return `${prefix}${now.toString(36)}${rand}`;
}
const ID = /^[a-z][0-9a-z]{6,24}$/;
export const isId = (value) => typeof value === 'string' && ID.test(value);

// A stored record, whether the client already parsed it or not.
export function parseRecord(raw) {
  let value = raw;
  if (typeof raw === 'string') {
    try {
      value = JSON.parse(raw);
    } catch {
      return null;
    }
  }
  return value && typeof value === 'object' ? value : null;
}

// 754 -> '12:34', 3754 -> '1:02:34'
export function clock(seconds) {
  const s = Math.max(0, Math.floor(Number(seconds) || 0));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const pad = (n) => String(n).padStart(2, '0');
  return h ? `${h}:${pad(m)}:${pad(s % 60)}` : `${m}:${pad(s % 60)}`;
}

// '12:34', '1:02:34' or '754' -> seconds, or null.
export function parseClock(raw) {
  const text = String(raw ?? '').trim();
  if (!/^\d{1,5}(:\d{1,2}){0,2}$/.test(text)) return null;
  return text.split(':').reduce((total, part) => total * 60 + Number(part), 0);
}

// Runs `work` over `items`, at most `limit` at a time. Never rejects: a failed
// item is reported as { error }, so one bad address cannot stop a batch.
export async function inBatches(items, limit, work) {
  const results = new Array(items.length);
  let next = 0;
  const worker = async () => {
    while (next < items.length) {
      const index = next;
      next += 1;
      try {
        results[index] = { value: await work(items[index], index) };
      } catch (error) {
        results[index] = { error };
      }
    }
  };
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
  return results;
}

// Text typed by people, for an HTML email.
export const esc = (value) =>
  String(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
