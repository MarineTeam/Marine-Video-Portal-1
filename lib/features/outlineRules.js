// A talk's outline with gaps to fill in. Pure; safe in the browser.
//
// Staff write it as text, with the words people fill in inside [[double square
// brackets]] and headings starting with #.
import { cleanBlock, cleanLine } from './util';

export const MAX_BLANKS = 200;
export const MAX_ANSWER = 200;
const BLANK = /\[\[([^[\]\n]{1,100})\]\]/g;

// -> { ok, text, blanks } or { ok: false, error }
export function cleanOutline(raw) {
  const text = cleanBlock(raw, 20000);
  const blanks = [...text.matchAll(BLANK)].length;
  if (blanks > MAX_BLANKS) return { ok: false, error: `There can be at most ${MAX_BLANKS} gaps` };
  if (text.replace(BLANK, '').includes('[[')) return { ok: false, error: 'A gap is not closed: write it as [[word]]' };
  return { ok: true, text, blanks };
}

// Lines of parts: a string, or { blank: its number, size }. The words
// themselves are left out, so what reaches a browser cannot give them away.
export function outlineLines(text) {
  let count = 0;
  return text.split('\n').map((line) => {
    const heading = /^#+\s+/.exec(line)?.[0].length || 0;
    const body = line.slice(heading);
    const parts = [];
    let at = 0;
    for (const match of body.matchAll(BLANK)) {
      if (match.index > at) parts.push(body.slice(at, match.index));
      parts.push({ blank: count, size: Math.max(6, Math.min(30, match[1].length + 2)) });
      count += 1;
      at = match.index + match[0].length;
    }
    if (at < body.length) parts.push(body.slice(at));
    return { heading: heading > 0, parts };
  });
}

// What fills each gap, and a name for it that survives the outline being
// edited: the second "grace" stays the second "grace" when a line is added.
export function blanksOf(text) {
  const seen = new Map();
  return [...text.matchAll(BLANK)].map(([, word]) => {
    const key = word.trim().toLowerCase();
    const nth = (seen.get(key) || 0) + 1;
    seen.set(key, nth);
    return { word: word.trim(), key: `${key}#${nth}` };
  });
}

export const cleanAnswer = (raw) => cleanLine(raw, MAX_ANSWER);
