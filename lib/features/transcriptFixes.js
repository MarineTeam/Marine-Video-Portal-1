// Corrections made to a transcript by hand.
//
//   transcript_fixes   hash, '<video id>' or '<video id>:<lang>' -> JSON list of
//                      { start, from, to }
//
// Kept apart from the transcript because a transcript can be fetched again —
// re-transcribed, or collected once more — which replaces every line. The
// corrections are then put back where the same words were misheard the same way.
// A line that now reads differently is left alone.
//
// Imports only lib/redis.js: the captions store calls applyFixes() on its way
// in, so reaching for lib/portal.js here would be a cycle.
import { redis, k } from '../redis';
import { parseRecord } from './util';

// A function in some of the portals and a ready client in another.
const db = () => (typeof redis === 'function' ? redis() : redis);
const KEY = () => k('transcript_fixes');
const field = (guid, lang) => (lang ? `${guid}:${lang}` : guid);

export const MAX_FIXES = 2000;
export const MAX_LINE = 500;

export function withFixes(cues, fixes) {
  if (!fixes.length) return cues;
  const byLine = new Map(fixes.map((fix) => [`${fix.start}|${fix.from}`, fix.to]));
  return cues.map((cue) => {
    const to = byLine.get(`${cue.start}|${cue.text}`);
    return to === undefined ? cue : { ...cue, text: to };
  });
}

// Adds edits to the stored list. An edit of an already corrected line updates
// that correction, so `from` always stays what the transcription said; putting
// a line back to what it said removes the correction.
export function mergeFixes(fixes, edits) {
  const out = fixes.map((fix) => ({ ...fix }));
  for (const edit of edits) {
    const earlier = out.find((fix) => fix.start === edit.start && fix.to === edit.from);
    if (earlier) earlier.to = edit.to;
    else out.push({ start: edit.start, from: edit.from, to: edit.to });
  }
  return out.filter((fix) => fix.from !== fix.to).slice(-MAX_FIXES);
}

async function read(guid, lang) {
  const list = parseRecord(await db().hget(KEY(), field(guid, lang)));
  return Array.isArray(list) ? list.filter((f) => typeof f?.from === 'string' && typeof f?.to === 'string') : [];
}

// Called on every transcript write. Best-effort: a correction that cannot be
// read must not lose the transcript it corrects.
export async function applyFixes(guid, lang, cues) {
  try {
    return withFixes(cues, await read(guid, lang));
  } catch (err) {
    console.error('Could not read transcript corrections:', err);
    return cues;
  }
}

export async function recordFixes(guid, lang, edits) {
  const next = mergeFixes(await read(guid, lang), edits);
  if (next.length) await db().hset(KEY(), { [field(guid, lang)]: JSON.stringify(next) });
  else await db().hdel(KEY(), field(guid, lang));
}

export async function forgetFixes(guid) {
  const fields = ((await db().hkeys(KEY())) || []).map(String);
  const mine = fields.filter((name) => name === guid || name.startsWith(`${guid}:`));
  if (mine.length) await db().hdel(KEY(), ...mine);
}

// The passages worked out from the old words (spokenStore.js). Here rather
// than there for the same reason: the captions store calls it.
export async function dropSpokenRefs(guid) {
  try {
    await db().hdel(k('spokenrefs'), guid);
    // Indexed again by the daily job (meaning.js).
    await db().hdel(k('meaning_index'), guid);
  } catch {
    // It is rebuilt from the transcript whenever it is missing; a stale entry
    // costs one passage match.
  }
}

// --- Editing ----------------------------------------------------------------

// Checks edits against the transcript as it is NOW. Each names the line AND
// what it said, so a page left open while the transcript changed is refused
// rather than writing over a line nobody looked at.
// -> { cues, edits } or { error }
export function applyEdits(cues, rawEdits) {
  if (!Array.isArray(rawEdits) || !rawEdits.length) return { error: 'Nothing to change' };
  const next = [...cues];
  const edits = [];
  for (const edit of rawEdits) {
    const cue = next[edit?.index];
    if (!cue || cue.text !== edit.from) {
      return { error: 'The transcript changed since you opened it — reload and try again' };
    }
    const to = String(edit.to ?? '').replace(/\s+/g, ' ').trim();
    if (!to) return { error: 'A line cannot be empty' };
    if (to.length > MAX_LINE) return { error: `A line can be at most ${MAX_LINE} characters` };
    if (to === cue.text) continue;
    next[edit.index] = { ...cue, text: to };
    edits.push({ start: cue.start, from: cue.text, to });
  }
  return { cues: next, edits };
}

const escapeForRegExp = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

// Every line containing `find`, as edits. Whole words, any capitals: replacing
// 'Ben' must not touch 'bench'.
export function replaceEverywhere(cues, find, replacement) {
  const needle = String(find || '').trim();
  if (!needle) return [];
  const pattern = new RegExp(`(^|[^\\p{L}\\p{N}])${escapeForRegExp(needle)}(?![\\p{L}\\p{N}])`, 'giu');
  const edits = [];
  cues.forEach((cue, index) => {
    const to = cue.text.replace(pattern, (_match, before) => `${before}${String(replacement ?? '')}`);
    if (to !== cue.text) edits.push({ index, from: cue.text, to });
  });
  return edits;
}
