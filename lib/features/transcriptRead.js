// Reading many transcripts at once, straight from the hashes the captions store
// keeps (`transcripts`, `transcripts_alt`, `transcript_langs`). One command per
// hash however many videos are asked about, where the store's own functions
// would cost one or two per video.
import { db, k, normalizeSpoken } from '../portal';
import { findMoment } from './moments';
import { parseRecord } from './util';

export function cuesFrom(raw) {
  const value = parseRecord(raw);
  return Array.isArray(value)
    ? value
        .filter((cue) => cue && typeof cue.text === 'string')
        .map((cue) => ({ start: Number(cue.start) || 0, end: Number(cue.end) || 0, text: cue.text }))
    : [];
}

// id -> cues in the video's default language, for the ones that have any.
export async function defaultCues(ids) {
  if (!ids.length) return {};
  const raw = (await db().hmget(k('transcripts'), ...ids)) || {};
  return Object.fromEntries(ids.map((id) => [id, cuesFrom(raw[id])]).filter(([, cues]) => cues.length));
}

// id -> { at, text, lang? } for each id that says `query`. The default track
// first; a translation is only read for a video whose default track missed.
export async function momentsIn(ids, query) {
  const out = {};
  const cues = await defaultCues(ids);
  for (const id of ids) {
    const moment = findMoment(cues[id], query, normalizeSpoken);
    if (moment) out[id] = moment;
  }
  const missed = ids.filter((id) => !out[id] && cues[id]);
  if (!missed.length) return out;

  const langs = (await db().hmget(k('transcript_langs'), ...missed)) || {};
  const fields = missed.flatMap((id) => {
    const index = parseRecord(langs[id]);
    return (Array.isArray(index?.all) ? index.all : [])
      .filter((lang) => lang !== index.default)
      .map((lang) => ({ id, lang, field: `${id}:${lang}` }));
  });
  if (!fields.length) return out;
  const raw = (await db().hmget(k('transcripts_alt'), ...fields.map((f) => f.field))) || {};
  for (const { id, lang, field } of fields) {
    if (out[id]) continue;
    const moment = findMoment(cuesFrom(raw[field]), query, normalizeSpoken);
    if (moment) out[id] = { ...moment, lang };
  }
  return out;
}
