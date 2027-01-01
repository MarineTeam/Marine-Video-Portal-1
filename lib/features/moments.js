// Where in a transcript a search phrase is said. Pure.
//
// The library search already knows THAT a video says something; this finds WHEN,
// so a result can open at that point. Matching is the search's own — the same
// normalised substring test — so a video it listed for its transcript is one
// this can place. A phrase that runs across two captions is found too: that is
// why the whole transcript is searched as one string, not caption by caption.
import { cleanGuids } from './util';

export const MIN_QUERY = 3;
export const MAX_IDS = 30;
const SNIPPET = 140;

export const parseIds = (raw) => cleanGuids(typeof raw === 'string' ? raw.split(',') : [], MAX_IDS);

// { at, text } or null. `normalize` is the search's normaliser.
export function findMoment(cues, query, normalize) {
  const needle = normalize(query);
  if (needle.length < MIN_QUERY) return null;
  let text = '';
  const starts = []; // where each cue begins in `text`
  for (const cue of cues || []) {
    starts.push(text.length);
    const words = normalize(cue.text);
    if (words) text += `${words} `;
  }
  const found = text.indexOf(needle);
  if (found < 0) return null;
  // The last cue that begins at or before the match.
  let index = 0;
  while (index + 1 < starts.length && starts[index + 1] <= found) index += 1;
  let snippet = cues[index].text;
  for (let i = index + 1; i < cues.length && snippet.length < SNIPPET / 2; i += 1) snippet += ` ${cues[i].text}`;
  snippet = snippet.replace(/\s+/g, ' ').trim();
  if (snippet.length > SNIPPET) snippet = `${snippet.slice(0, SNIPPET - 1).trimEnd()}…`;
  return { at: Math.max(0, Math.floor(cues[index].start)), text: snippet };
}
