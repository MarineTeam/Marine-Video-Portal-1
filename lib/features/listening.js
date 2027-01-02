// Listening with the screen off, saving for offline, and true audio files.
//
//   listening   string, JSON { listen, downloads: 'off' | 'audio' | 'video' }
//   audio       hash, video id -> JSON { bytes, at }
//
// Off until staff turn it on, because it hands the browser a direct (signed,
// short-lived) address of a media file, which the normal player never does.
//
// bunny Stream makes no audio. scripts/make-audio.mjs, run by a scheduled
// GitHub workflow, turns each video into an MP3 in the storage zone; it is
// then served through a pull zone on that storage:
//   BUNNY_AUDIO_HOSTNAME   the pull zone's host name
//   BUNNY_AUDIO_TOKEN_KEY  its token authentication key. REQUIRED: the same
//                          zone holds handouts, so it must not be open.
// Until a video has one, listening plays its smallest video file instead.
import { createHash } from 'node:crypto';
import { db, k, videoFileUrl } from '../portal';
import { listFiles, removeFile, storageFolder, storageOn } from './storage';
import { isGuid, parseRecord } from './util';

const SETTING = () => k('listening');
const AUDIO = () => k('audio');
const DOWNLOADS = ['off', 'audio', 'video'];

export const cleanListening = (input) => ({
  listen: input?.listen === true,
  downloads: DOWNLOADS.includes(input?.downloads) ? input.downloads : 'off',
});
// Unreadable counts as off.
export async function listeningSettings() {
  try {
    return cleanListening(parseRecord(await db().get(SETTING())));
  } catch {
    return cleanListening(null);
  }
}
export const saveListening = (settings) => db().set(SETTING(), JSON.stringify(settings));

const env = (name) => (process.env[name] || '').trim();
export const audioServed = () => Boolean(storageOn() && env('BUNNY_AUDIO_HOSTNAME') && env('BUNNY_AUDIO_TOKEN_KEY'));
export const audioFile = (guid) => `audio/${guid}.mp3`;

// bunny's pull zone token: base64url(SHA256(key + path + expiry)). Their
// formula, checked by their servers; this is not a password being stored.
export function storedUrl(file, ttlSeconds) {
  if (!audioServed()) return null;
  const host = env('BUNNY_AUDIO_HOSTNAME').replace(/^https?:\/\//, '').replace(/\/+$/, '');
  const path = `/${storageFolder()}/${file}`;
  const expires = Math.floor(Date.now() / 1000) + ttlSeconds;
  const token = createHash('sha256').update(`${env('BUNNY_AUDIO_TOKEN_KEY')}${path}${expires}`).digest('base64url');
  return `https://${host}${path}?token=${token}&expires=${expires}`;
}

export const audioUrl = (guid, ttlSeconds) => (isGuid(guid) ? storedUrl(audioFile(guid), ttlSeconds) : null);

// video id -> { bytes, at }, for the ones converted. Empty when they could not
// be served, and when it cannot be read: a feed falls back to video.
export async function audioIndex() {
  if (!audioServed()) return {};
  try {
    const raw = (await db().hgetall(AUDIO())) || {};
    return Object.fromEntries(Object.entries(raw).map(([guid, v]) => [guid, parseRecord(v)]).filter(([, v]) => v?.bytes > 0));
  } catch {
    return {};
  }
}

// Where to play or fetch one video from: { url, type, bytes }, or null.
// Whoever calls has already decided that this person may have it.
export async function mediaFor(guid, kind, ttlSeconds) {
  if (kind === 'audio' && audioServed()) {
    const audio = parseRecord(await db().hget(AUDIO(), guid));
    if (audio?.bytes > 0) return { url: audioUrl(guid, ttlSeconds), type: 'audio/mpeg', bytes: audio.bytes };
  }
  const url = await videoFileUrl(guid, ttlSeconds);
  return url ? { url, type: 'video/mp4', bytes: 0 } : null;
}

// --- The conversion job -----------------------------------------------------

// Up to `limit` videos with no audio yet, newest first, each with an address
// to read it from.
export async function audioJobs(videos, limit) {
  const done = new Set(((await db().hkeys(AUDIO())) || []).map(String));
  const waiting = videos
    .filter((v) => !done.has(v.guid))
    .sort((a, b) => Date.parse(b.dateUploaded || 0) - Date.parse(a.dateUploaded || 0));
  const jobs = [];
  for (const video of waiting.slice(0, limit)) {
    const source = await videoFileUrl(video.guid, 6 * 3600);
    if (source) jobs.push({ guid: video.guid, source, path: `${storageFolder()}/${audioFile(video.guid)}` });
  }
  return { jobs, waiting: waiting.length };
}
// Believes the storage zone, not the caller, about what is there.
export async function registerAudio(guid, now = Date.now()) {
  const file = (await listFiles('audio')).find((f) => f.name === `${guid}.mp3`);
  if (!file?.size) return false;
  await db().hset(AUDIO(), { [guid]: JSON.stringify({ bytes: file.size, at: new Date(now).toISOString() }) });
  return true;
}
export async function forgetAudio(guid) {
  if (!Number(await db().hdel(AUDIO(), guid)) || !storageOn()) return;
  await removeFile(audioFile(guid));
}
