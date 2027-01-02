// A reading plan's days, written one to a line. Pure; the admin form uses it.
import { bookInfo, formatReference, parseReferences } from '../scripture';

export const MAX_DAYS = 400;

// 'John 3; Psalm 23' per line -> { days: ['John 3; Psalms 23'], bad: [line no] }
export function parseDays(text) {
  const days = [];
  const bad = [];
  String(text || '')
    .split(/\r?\n/)
    .forEach((line, i) => {
      if (!line.trim()) return;
      // A number in front ('Day 4:', '4.') is how people number a list.
      const passages = line.replace(/^\s*(?:day\s+\d{1,3}\s*[:.)-]?|\d{1,3}\s*[.)])\s*/i, '');
      const refs = parseReferences(passages, { strict: false });
      if (refs.length) days.push(refs.map(formatReference).join('; '));
      else bad.push(i + 1);
    });
  return { days: days.slice(0, MAX_DAYS), bad, tooMany: days.length > MAX_DAYS };
}

// Whole books spread over some days, as evenly as chapters allow. 'Mark, John'
// over 20 -> lines for parseDays. Null when something is not a book.
export function spreadBooks(names, count) {
  const chapters = [];
  for (const name of String(names || '').split(',').map((n) => n.trim()).filter(Boolean)) {
    const found = parseReferences(`${name} 1`, { strict: false })[0];
    if (!found) return null;
    for (let c = 1; c <= bookInfo(found.book).chapters; c += 1) chapters.push({ book: found.book, chapter: c });
  }
  const days = Math.min(Math.max(1, Math.floor(Number(count) || 0)), MAX_DAYS, chapters.length);
  if (!chapters.length) return null;
  return Array.from({ length: days }, (_, d) => {
    const part = chapters.slice(Math.round((d * chapters.length) / days), Math.round(((d + 1) * chapters.length) / days));
    const runs = [];
    for (const { book, chapter } of part) {
      const run = runs[runs.length - 1];
      if (run?.book === book) run.end = chapter;
      else runs.push({ book, start: chapter, end: chapter });
    }
    return runs
      .map(({ book, start, end }) => (bookInfo(book).chapters === 1 ? `${book} 1:1-25` : `${book} ${start}${end > start ? `-${end}` : ''}`))
      .join('; ');
  }).join('\n');
}
