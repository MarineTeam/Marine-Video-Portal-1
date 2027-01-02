// Work that takes longer than the website's host allows, done by a scheduled
// GitHub workflow (scripts/make-media.mjs): spoken translations and short clips.
//
//   voices      hash, "<video>:<language>" -> JSON { state, voice, by, at, words, bytes }
//   clips       hash, id -> JSON { id, guid, title, start, end, fit, captions, state, by, at, bytes }
//   media_job   string, JSON { at, voices }   when the workflow last asked, and
//                                             whether it has a voice to speak with
//
// state: 'wanted' -> 'ready' -> 'published' (a voice) or 'approved' (a clip), or
// 'failed'. Files are kept in the storage zone and served as converted audio is.
import { createHash } from 'node:crypto';
import { db, k, transcriptCues, transcriptLanguages, videoFileUrl } from '../portal';
import { cronSecret } from '../cronAuth';
import { audioServed, storedUrl } from './listening';
import { listFiles, removeFile, storageFolder, storageOn } from './storage';
import { isGuid, isId, newId, parseRecord } from './util';

const VOICES = () => k('voices');
const CLIPS = () => k('clips');
const JOB = () => k('media_job');

// Languages there is a voice for: the code a transcript has -> Google's.
export const SPOKEN = {
  en: 'en-US', es: 'es-US', fr: 'fr-FR', pt: 'pt-BR', zh: 'cmn-CN', de: 'de-DE', it: 'it-IT', nl: 'nl-NL', pl: 'pl-PL',
  ru: 'ru-RU', uk: 'uk-UA', hi: 'hi-IN', ja: 'ja-JP', ko: 'ko-KR', vi: 'vi-VN', id: 'id-ID', sw: 'sw-KE', ar: 'ar-XA',
};
export const SPEAKERS = { low: 'Charon', high: 'Kore' };
export const mediaReady = () => audioServed() && Boolean(cronSecret());
export const lastRun = async () => parseRecord(await db().get(JOB()));

const voiceFile = (guid, lang) => `voice/${guid}-${lang}.mp3`;
const clipFile = (id) => `clips/${id}.mp4`;
const wordsOf = (cues) => createHash('sha256').update(cues.map((c) => c.text).join('\n')).digest('hex').slice(0, 16);

// --- Voices ------------------------------------------------------------------

async function voiceOf(guid, lang) {
  return parseRecord(await db().hget(VOICES(), `${guid}:${lang}`));
}
const saveVoice = (guid, lang, voice) => db().hset(VOICES(), { [`${guid}:${lang}`]: JSON.stringify(voice) });

// For staff: every language this video has been translated into.
export async function voicesFor(guid) {
  const languages = await transcriptLanguages(guid);
  const out = [];
  for (const lang of languages.all.filter((l) => l !== languages.default && Object.hasOwn(SPOKEN, l))) {
    const [voice, cues] = [await voiceOf(guid, lang), await transcriptCues(guid, lang)];
    out.push({
      lang,
      letters: cues.reduce((n, c) => n + c.text.length, 0),
      state: voice?.state || null,
      // The translation was corrected after this was spoken.
      old: Boolean(voice && voice.words !== wordsOf(cues)),
      url: ['ready', 'published'].includes(voice?.state) ? storedUrl(voiceFile(guid, lang), 4 * 3600) : null,
    });
  }
  return out;
}
export async function askVoice(guid, lang, speaker, by, now = Date.now()) {
  const languages = await transcriptLanguages(guid);
  if (!Object.hasOwn(SPOKEN, lang) || lang === languages.default || !languages.all.includes(lang)) return false;
  await saveVoice(guid, lang, { state: 'wanted', voice: SPEAKERS[speaker] || SPEAKERS.low, by, at: now, words: wordsOf(await transcriptCues(guid, lang)) });
  return true;
}
export async function publishVoice(guid, lang, on) {
  const voice = await voiceOf(guid, lang);
  if (!['ready', 'published'].includes(voice?.state)) return false;
  await saveVoice(guid, lang, { ...voice, state: on ? 'published' : 'ready' });
  return true;
}
// -> [{ lang, url }], for a viewer who may watch the video.
export async function publishedVoices(guid, languages) {
  if (!audioServed() || !languages.length) return [];
  const raw = (await db().hmget(VOICES(), ...languages.map((l) => `${guid}:${l}`))) || {};
  return languages
    .filter((l) => parseRecord(raw[`${guid}:${l}`])?.state === 'published')
    .map((lang) => ({ lang, url: storedUrl(voiceFile(guid, lang), 4 * 3600) }));
}
export async function dropVoice(guid, lang) {
  await db().hdel(VOICES(), `${guid}:${lang}`);
  if (storageOn()) await removeFile(voiceFile(guid, lang)).catch((err) => console.error('Could not delete a spoken translation:', err));
}

// Cues put back together into sentences, which are spoken whole. Each starts
// when its first words do.
export function sentences(cues, most = 400) {
  const out = [];
  let open = null;
  for (const cue of cues) {
    const text = cue.text.replace(/\s+/g, ' ').trim();
    if (!text) continue;
    if (open && (open.text.length + text.length > most || cue.start - open.end > 2)) open = null;
    if (!open) out.push((open = { start: cue.start, end: cue.end, text }));
    else Object.assign(open, { end: cue.end, text: `${open.text} ${text}` });
    if (/[.!?。！？…][”"’')]*$/.test(text)) open = null;
  }
  return out;
}

// --- Clips -------------------------------------------------------------------

export const FITS = ['centre', 'left', 'right', 'whole'];
export const MIN_CLIP = 5;
export const MAX_CLIP = 180;

export async function listClips() {
  return Object.values((await db().hgetall(CLIPS())) || {})
    .map(parseRecord)
    .filter((c) => isId(c?.id) && isGuid(c.guid))
    .sort((a, b) => b.at - a.at);
}
export async function getClip(id) {
  return isId(id) ? parseRecord(await db().hget(CLIPS(), id)) : null;
}
const saveClip = (clip) => db().hset(CLIPS(), { [clip.id]: JSON.stringify(clip) });
export async function askClip({ guid, title, start, end, fit, captions }, by, now = Date.now()) {
  const clip = { id: newId('c', now), guid, title, start, end, fit, captions, state: 'wanted', by, at: now };
  await saveClip(clip);
  return clip;
}
export async function approveClip(id, by) {
  const clip = await getClip(id);
  if (clip?.state !== 'ready') return null;
  await saveClip({ ...clip, state: 'approved', approvedBy: by });
  return clip;
}
export const clipUrl = (clip) => (['ready', 'approved'].includes(clip.state) ? storedUrl(clipFile(clip.id), 4 * 3600) : null);
export async function dropClip(id) {
  await db().hdel(CLIPS(), id);
  if (storageOn()) await removeFile(clipFile(id)).catch((err) => console.error('Could not delete a clip:', err));
}

// --- The workflow's side -----------------------------------------------------

// What to make, each with an address to read it from or the words to say.
export async function mediaWork({ voices: canSpeak, peek = false }, now = Date.now()) {
  await db().set(JOB(), JSON.stringify({ at: now, voices: canSpeak }));
  const clips = (await listClips()).filter((c) => c.state === 'wanted').reverse();
  const rows = canSpeak ? Object.entries((await db().hgetall(VOICES())) || {}) : [];
  const voices = rows.map(([id, raw]) => ({ id, ...parseRecord(raw) })).filter((v) => v.state === 'wanted').sort((a, b) => a.at - b.at);
  if (peek) return { waiting: clips.length + voices.length };
  const out = { clips: [], voices: [] };
  for (const clip of clips.slice(0, 10)) {
    const cues = clip.captions ? await transcriptCues(clip.guid) : [];
    out.clips.push({
      id: clip.id,
      source: await videoFileUrl(clip.guid, 6 * 3600),
      start: clip.start,
      end: clip.end,
      fit: clip.fit,
      cues: cues
        .filter((c) => c.end > clip.start && c.start < clip.end)
        .map((c) => ({ start: Math.max(0, c.start - clip.start), end: Math.min(c.end, clip.end) - clip.start, text: c.text })),
      path: `${storageFolder()}/${clipFile(clip.id)}`,
    });
  }
  for (const voice of voices.slice(0, 4)) {
    const [guid, lang] = voice.id.split(':');
    out.voices.push({
      id: voice.id,
      language: SPOKEN[lang],
      voice: `${SPOKEN[lang]}-Chirp3-HD-${voice.voice}`,
      parts: sentences(await transcriptCues(guid, lang)),
      path: `${storageFolder()}/${voiceFile(guid, lang)}`,
    });
  }
  return out;
}

// Believes the storage zone, not the caller, about what is there.
export async function mediaMade(kind, id, ok) {
  const clip = kind === 'clip' ? await getClip(id) : null;
  const [guid, lang] = String(id).split(':');
  const voice = kind === 'voice' && isGuid(guid) ? await voiceOf(guid, lang) : null;
  const record = clip || voice;
  if (record?.state !== 'wanted') return false;
  const save = (next) => (clip ? saveClip({ ...clip, ...next }) : saveVoice(guid, lang, { ...voice, ...next }));
  if (!ok) {
    await save({ state: 'failed' });
    return true;
  }
  const [folder, name] = (clip ? clipFile(clip.id) : voiceFile(guid, lang)).split('/');
  const file = (await listFiles(folder)).find((f) => f.name === name);
  if (!file?.size) return false;
  await save({ state: 'ready', bytes: file.size });
  return true;
}

export async function forgetMedia(guid) {
  for (const clip of await listClips()) if (clip.guid === guid) await dropClip(clip.id);
  for (const field of (await db().hkeys(VOICES())) || []) {
    const [of, lang] = String(field).split(':');
    if (of === guid) await dropVoice(guid, lang);
  }
}
