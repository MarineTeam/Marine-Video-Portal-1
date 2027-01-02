// Finding videos by what they are about, in any language.
//
//   VOYAGE_API_KEY         turns this on
//   VOYAGE_MODEL           voyage-4 unless set
//   meaning_index          hash, video id -> base64: one vector per quarter hour or so
//   meaning:<video>        string, JSON { at: [seconds], v: base64 }: one per 90 seconds
//
// A service turns each stretch of a transcript, and then each search, into a
// list of numbers that is close to another when the two mean much the same.
// Comparing them happens here. Two sizes, because reading every stretch of a
// whole library for one search would be far too much: the coarse ones pick the
// likely videos, and only those are looked at closely.
import { db, k } from '../portal';
import { defaultCues } from './transcriptRead';
import { parseRecord } from './util';

const env = (name) => (process.env[name] || '').trim();
export const meaningOn = () => Boolean(env('VOYAGE_API_KEY'));

const SIZE = 256;
const CHUNK_SECONDS = 90;
const COARSE = 10; // stretches in each coarse vector
const MAX_CHUNKS = 600;
const LIKELY = 20;
const KEEP_MS = 5 * 60 * 1000;
const INDEX = () => k('meaning_index');
const fineKey = (guid) => k(`meaning:${guid}`);

const pack = (vectors) => Buffer.concat(vectors.map((v) => Buffer.from(Int8Array.from(v).buffer))).toString('base64');
export function unpack(text) {
  const bytes = Buffer.from(String(text || ''), 'base64');
  const all = new Int8Array(bytes.buffer, bytes.byteOffset, bytes.length);
  return Array.from({ length: Math.floor(all.length / SIZE) }, (_, i) => all.subarray(i * SIZE, (i + 1) * SIZE));
}
export function closeness(a, b) {
  let [dot, aa, bb] = [0, 0, 0];
  for (let i = 0; i < a.length; i += 1) {
    dot += a[i] * b[i];
    aa += a[i] * a[i];
    bb += b[i] * b[i];
  }
  return aa && bb ? dot / Math.sqrt(aa * bb) : 0;
}
function middleOf(vectors) {
  const sum = new Array(SIZE).fill(0);
  for (const v of vectors) for (let i = 0; i < SIZE; i += 1) sum[i] += v[i];
  const most = Math.max(1, ...sum.map(Math.abs));
  return sum.map((n) => Math.round((n / most) * 127));
}

async function embed(texts, type, timeoutMs) {
  const res = await fetch('https://api.voyageai.com/v1/embeddings', {
    method: 'POST',
    headers: { authorization: `Bearer ${env('VOYAGE_API_KEY')}`, 'content-type': 'application/json' },
    body: JSON.stringify({ input: texts, model: env('VOYAGE_MODEL') || 'voyage-4', input_type: type, output_dimension: SIZE, output_dtype: 'int8' }),
    signal: AbortSignal.timeout(timeoutMs),
  });
  if (!res.ok) throw new Error(`The meaning service answered ${res.status}`);
  const rows = (await res.json())?.data;
  const out = [];
  for (const row of Array.isArray(rows) ? rows : []) out[row.index] = row.embedding;
  if (out.length !== texts.length || !texts.every((_, i) => out[i]?.length === SIZE)) throw new Error('The meaning service gave an incomplete answer');
  return out;
}

// [{ at, text }], each about a minute and a half of speech.
export function stretches(cues) {
  const out = [];
  let from = null;
  for (const cue of cues) {
    if (from === null || cue.start - from >= CHUNK_SECONDS) {
      from = cue.start;
      out.push({ at: Math.floor(cue.start), text: '' });
    }
    const last = out[out.length - 1];
    last.text = `${last.text} ${cue.text.replace(/\s+/g, ' ')}`.trim().slice(0, 3000);
  }
  return out.filter((s) => s.text).slice(0, MAX_CHUNKS);
}

let held = null; // { at, index }
async function coarseIndex() {
  if (!held || Date.now() - held.at > KEEP_MS) {
    const raw = (await db().hgetall(INDEX())) || {};
    held = { at: Date.now(), index: new Map(Object.entries(raw).map(([guid, v]) => [guid, unpack(v)])) };
  }
  return held.index;
}

export async function indexVideo(guid) {
  const parts = stretches((await defaultCues([guid]))[guid] || []);
  if (!parts.length) return false;
  const vectors = [];
  // Well inside what the service takes at once.
  for (let i = 0; i < parts.length; i += 120) vectors.push(...(await embed(parts.slice(i, i + 120).map((p) => p.text), 'document', 25000)));
  const coarse = [];
  for (let i = 0; i < vectors.length; i += COARSE) coarse.push(middleOf(vectors.slice(i, i + COARSE)));
  await db().set(fineKey(guid), JSON.stringify({ at: parts.map((p) => p.at), v: pack(vectors) }));
  // Last: a video is only searched once all of it is there.
  await db().hset(INDEX(), { [guid]: pack(coarse) });
  held = null;
  return true;
}

// What has a transcript, and what of that is not indexed yet.
export async function meaningState(videos) {
  const [spoken, done] = await Promise.all([db().hkeys(k('transcripts')), db().hkeys(INDEX())]);
  const [has, indexed] = [new Set((spoken || []).map(String)), new Set((done || []).map(String))];
  const able = videos.filter((v) => has.has(v.guid));
  return { total: able.length, waiting: able.filter((v) => !indexed.has(v.guid)).map((v) => v.guid) };
}

// -> { done, waiting, failed }
export async function indexMore(videos, { budgetMs = 25000, most = 200 } = {}) {
  const started = Date.now();
  const { waiting } = await meaningState(videos);
  let done = 0;
  let failed = 0;
  for (const guid of waiting.slice(0, most)) {
    if (Date.now() - started > budgetMs || failed >= 2) break;
    try {
      if (await indexVideo(guid)) done += 1;
    } catch (err) {
      console.error('Could not index a transcript by meaning:', err);
      failed += 1;
    }
  }
  return { done, waiting: waiting.length - done, failed };
}
export async function forgetMeaning(guid) {
  await db().hdel(INDEX(), guid);
  await db().del(fineKey(guid));
  held = null;
}
export async function forgetAllMeaning() {
  await db().del(INDEX());
  held = null;
}

// The moments closest to what was asked, among these videos only, best first:
// [{ guid, at, text, score }]
export async function closest(guids, question, { most = 8, perVideo = 1 } = {}) {
  const index = await coarseIndex();
  const known = guids.filter((guid) => index.has(guid));
  if (!known.length) return [];
  const [asked] = await embed([question], 'query', 8000);
  const likely = known
    .map((guid) => ({ guid, score: Math.max(...index.get(guid).map((v) => closeness(asked, v))) }))
    .sort((a, b) => b.score - a.score)
    .slice(0, LIKELY);
  const fine = (await db().mget(...likely.map(({ guid }) => fineKey(guid)))) || [];
  const found = likely
    .flatMap(({ guid }, i) => {
      const record = parseRecord(fine[i]);
      if (!Array.isArray(record?.at)) return [];
      return unpack(record.v)
        .map((v, n) => ({ guid, at: record.at[n], score: closeness(asked, v) }))
        .sort((a, b) => b.score - a.score)
        .slice(0, perVideo);
    })
    .sort((a, b) => b.score - a.score);
  // Something is always closest, even to nonsense, so what is much further off
  // than the best is left out.
  const near = found.filter((m) => m.score > 0 && m.score >= found[0].score * 0.75).slice(0, most);
  const cues = await defaultCues([...new Set(near.map((m) => m.guid))]);
  return near
    .map((m) => ({ ...m, text: (cues[m.guid] || []).filter((c) => c.start >= m.at && c.start < m.at + CHUNK_SECONDS).map((c) => c.text).join(' ').replace(/\s+/g, ' ') }))
    .filter((m) => m.text);
}
