// Bible passages SAID in a recording, read from its transcript. Pure.
//
// Notes and titles write 'Philippians 2:5-8'. Speech does not: a transcript has
// 'Philippians chapter two, verses five to eight', or 'chapter 2 verse 5' after
// the book was named. This rewrites the spoken form into the written one and
// hands it to the same parser (lib/scripture.js) that reads notes, so a book
// name is accepted or refused by one rule.
//
// Deliberately narrow. 'Mark five' is as likely a person and a number as a
// passage, so a reference counts only when it says 'chapter', says 'verse', or
// was transcribed with a colon. Missing one is a small loss; filing a talk
// under a passage it never mentions is a wrong answer.
import { formatReference, parseReferences } from '../scripture';

export const MAX_SPOKEN = 40;

const ONES = {
  one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10,
  eleven: 11, twelve: 12, thirteen: 13, fourteen: 14, fifteen: 15, sixteen: 16, seventeen: 17,
  eighteen: 18, nineteen: 19,
};
const TENS = { twenty: 20, thirty: 30, forty: 40, fifty: 50, sixty: 60, seventy: 70, eighty: 80, ninety: 90 };
const ORDINAL_BOOK = { first: '1', second: '2', third: '3', '1st': '1', '2nd': '2', '3rd': '3' };
const LINKS = new Set(['to', 'through', 'thru', 'until']);

// The number starting at words[i], as { value, next }, or null.
function numberAt(words, i) {
  const word = words[i];
  if (word === undefined) return null;
  if (/^\d{1,3}$/.test(word)) return { value: Number(word), next: i + 1 };
  // 'psalm one nineteen' and 'a hundred and nineteen'
  const hundred = (word === 'a' || word === 'one') && words[i + 1] === 'hundred';
  if (hundred) {
    const skip = words[i + 2] === 'and' ? i + 3 : i + 2;
    const rest = numberAt(words, skip);
    return rest && rest.value < 100 ? { value: 100 + rest.value, next: rest.next } : { value: 100, next: i + 2 };
  }
  if (TENS[word]) {
    const unit = ONES[words[i + 1]];
    return unit && unit < 10 ? { value: TENS[word] + unit, next: i + 2 } : { value: TENS[word], next: i + 1 };
  }
  return ONES[word] ? { value: ONES[word], next: i + 1 } : null;
}

// Lowercase words, with '2:5' kept whole and '2:5-8' split into '2:5' '-' '8'.
function tokens(text) {
  return String(text || '')
    .toLowerCase()
    .replace(/[\u2013\u2014]/g, '-')
    .replace(/(\d)-(\d)/g, '$1 - $2')
    .replace(/([a-z])-(?=[a-z])/g, '$1 ') // 'twenty-three'
    .replace(/-/g, ' - ')
    .replace(/[^a-z0-9:\- ]+/g, ' ')
    .split(/\s+/)
    .filter((word) => word && word !== ':');
}

// Names said in more than one way. Otherwise only a book's whole name counts:
// people say names in full, and short forms ('act', 'song') are ordinary words.
const ALSO_SAID = { psalm: 'Psalms', revelations: 'Revelation', 'song of solomon': 'Song of Songs' };

// The book with exactly this name, or null.
function bookNamed(name) {
  if (Object.hasOwn(ALSO_SAID, name)) return ALSO_SAID[name];
  const written = name.replace(/[a-z]+/g, (word) => word[0].toUpperCase() + word.slice(1));
  const book = parseReferences(`${written} 1`)[0]?.book;
  return book?.toLowerCase() === name ? book : null;
}

// The book named in the words just before `end`, or null.
// Longest first, so 'song of solomon' wins and '1 corinthians' beats a bare
// 'corinthians'.
function bookBefore(words, end) {
  for (let size = Math.min(4, end); size >= 1; size -= 1) {
    const slice = words.slice(end - size, end);
    slice[0] = ORDINAL_BOOK[slice[0]] || (size > 1 && ONES[slice[0]] <= 3 ? String(ONES[slice[0]]) : slice[0]);
    const book = bookNamed(slice.join(' '));
    if (book) return book;
  }
  return null;
}

// Labels, e.g. ['Philippians 2:5-8'], first-said first, no repeats.
export function spokenReferences(text) {
  const words = tokens(text);
  const labels = new Set();

  for (let i = 1; i < words.length && labels.size < MAX_SPOKEN; i += 1) {
    let chapter = null;
    let verse = null;
    let next = i;
    let bookEnd = i;

    const colon = /^(\d{1,3}):(\d{1,3})$/.exec(words[i]);
    if (colon) {
      chapter = Number(colon[1]);
      verse = Number(colon[2]);
      next = i + 1;
      // 'Philippians chapter 2:5' as well as 'Philippians 2:5'
      if (words[i - 1] === 'chapter') bookEnd = i - 1;
    } else if (words[i] === 'chapter') {
      const number = numberAt(words, i + 1);
      if (!number) continue;
      chapter = number.value;
      next = number.next;
    } else {
      // 'John three verse sixteen': a bare number counts only if 'verse' follows.
      const number = numberAt(words, i);
      if (!number || !['verse', 'verses'].includes(words[number.next])) continue;
      chapter = number.value;
      next = number.next;
    }
    const book = bookBefore(words, bookEnd);
    if (!book) continue;

    if (verse === null) {
      let at = next;
      if (words[at] === 'and') at += 1;
      if (words[at] === 'verse' || words[at] === 'verses') {
        const number = numberAt(words, at + 1);
        if (number) {
          verse = number.value;
          next = number.next;
        }
      }
    }
    let written = `${book} ${chapter}`;
    if (verse !== null) {
      written += `:${verse}`;
      if (LINKS.has(words[next]) || words[next] === '-') {
        const skip = ['verse', 'verses'].includes(words[next + 1]) ? next + 2 : next + 1;
        const last = numberAt(words, skip);
        if (last && last.value > verse) written += `-${last.value}`;
      }
    }
    for (const ref of parseReferences(written).slice(0, 1)) labels.add(formatReference(ref));
  }
  return [...labels];
}
