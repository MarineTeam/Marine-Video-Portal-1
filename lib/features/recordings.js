// Turning a finished live event into a video in the library.
//
//   CLOUDFLARE_ACCOUNT_ID, CLOUDFLARE_STREAM_TOKEN   for Cloudflare Stream
//   VIMEO_TOKEN                                      for a single Vimeo video
//   recordings_looked   string, set while it is too soon to look again
//
// Both services keep a recording of what was streamed and will hand over a file
// of it to the account that streamed it. YouTube offers no such file, so those
// recordings are downloaded from its studio and added by hand. An event streamed
// by bunny from this library is already a video here.
import { anyVideo, db, k } from '../portal';
import { listImports, oneAtATime, settleImports, startImport } from './imports';
import { phaseOf } from './live';
import { sendFollowUps } from './liveFollow';
import { listEvents, setRecording } from './liveStore';
import { limitRecording } from './review';
import { isGuid } from './util';

const env = (name) => (process.env[name] || '').trim();
const LOOK_FOR_MS = 7 * 24 * 3600 * 1000;

export const services = () => ({
  cloudflare: Boolean(env('CLOUDFLARE_ACCOUNT_ID') && env('CLOUDFLARE_STREAM_TOKEN')),
  vimeo: Boolean(env('VIMEO_TOKEN')),
});

// What an event is streamed by: { kind, id }, or null when there is nothing to
// fetch a recording from.
export function sourceOf(embedUrl) {
  if (!embedUrl) return null;
  const url = new URL(embedUrl);
  const path = url.pathname.split('/').filter(Boolean);
  if (url.hostname.endsWith('.cloudflarestream.com') && /^[0-9a-f]{32}$/i.test(path[0])) return { kind: 'cloudflare', id: path[0] };
  if (url.hostname === 'player.vimeo.com' && /^\d+$/.test(path[1])) return { kind: 'vimeo', id: path[1] };
  if (url.hostname === 'iframe.mediadelivery.net' && path[1] === env('BUNNY_LIBRARY_ID') && isGuid(path[2])) return { kind: 'here', id: path[2] };
  return null;
}

async function ask(url, token, body) {
  const res = await fetch(url, {
    method: body ? 'POST' : 'GET',
    headers: { authorization: `Bearer ${token}`, accept: 'application/json', ...(body ? { 'content-type': 'application/json' } : {}) },
    body: body ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(10000),
  });
  if (!res.ok) throw new Error(`${new URL(url).hostname} answered ${res.status}`);
  return res.json();
}

// Each answers { url }, or { wait: why }.
async function fromCloudflare(id, event) {
  const base = `https://api.cloudflare.com/client/v4/accounts/${encodeURIComponent(env('CLOUDFLARE_ACCOUNT_ID'))}/stream`;
  const call = async (path, body) => (await ask(`${base}${path}`, env('CLOUDFLARE_STREAM_TOKEN'), body))?.result;
  const videos = (await call(`/live_inputs/${id}/videos`)) || [];
  if (videos.some((v) => v.status?.state === 'live-inprogress')) return { wait: 'still streaming' };
  // The same input is used every week, and a stream that dropped is several.
  const from = Date.parse(event.startsAt) - 2 * 3600 * 1000;
  const until = Date.parse(event.endsAt || event.startsAt) + 6 * 3600 * 1000;
  const [video] = videos
    .filter((v) => v.status?.state === 'ready' && Date.parse(v.created) >= from && Date.parse(v.created) <= until)
    .sort((a, b) => (Number(b.duration) || 0) - (Number(a.duration) || 0));
  if (!video) return { wait: 'no recording there yet' };
  const file = ((await call(`/${video.uid}/downloads`)) || {}).default || ((await call(`/${video.uid}/downloads`, {})) || {}).default;
  if (file?.status === 'error') return { wait: 'the service could not make a file of it' };
  if (file?.status !== 'ready' || !file.url) return { wait: 'the service is making a file of it' };
  if (!video.requireSignedURLs) return { url: file.url };
  const { token } = (await call(`/${video.uid}/token`, { downloadable: true })) || {};
  return token ? { url: file.url.replace(video.uid, token) } : { wait: 'the service gave no key to the file' };
}
async function fromVimeo(id) {
  const video = await ask(`https://api.vimeo.com/videos/${id}?fields=status,download`, env('VIMEO_TOKEN'));
  const files = (video?.download || []).filter((f) => typeof f?.link === 'string');
  const [best] = files.sort((a, b) => (b.height <= 1080) - (a.height <= 1080) || b.height - a.height);
  return best ? { url: best.link } : { wait: 'no file to download there yet' };
}

const isDue = (event, now) =>
  event.record &&
  !event.recordingId &&
  phaseOf(event, now) === 'over' &&
  now - Date.parse(event.endsAt || event.startsAt) < LOOK_FOR_MS;

// Events waiting for a recording -> what was found. Errors are per event.
async function look(now) {
  const due = (await listEvents()).filter((event) => isDue(event, now));
  if (!due.length) return {};
  const started = new Set((await listImports()).map((i) => i.eventId));
  const on = services();
  const out = {};
  for (const event of due.filter((e) => !started.has(e.id))) {
    try {
      const source = sourceOf(event.embedUrl);
      if (source?.kind === 'here') {
        const video = await anyVideo(source.id);
        if (video && event.groupIds.length) await limitRecording(video.guid, event.groupIds);
        if (video) await setRecording(event.id, video.guid);
        out[event.id] = video ? 'found' : 'no recording there yet';
        continue;
      }
      if (!source || !on[source.kind]) {
        out[event.id] = 'this service is not set up for it';
        continue;
      }
      const found = source.kind === 'cloudflare' ? await fromCloudflare(source.id, event) : await fromVimeo(source.id);
      if (found.wait) {
        out[event.id] = found.wait;
        continue;
      }
      const made = await startImport({ url: found.url, title: event.title, source: source.kind, eventId: event.id, groupIds: event.groupIds }, now);
      out[event.id] = made.ok ? 'on its way' : made.error;
    } catch (err) {
      console.error('Could not look for a recording:', err);
      out[event.id] = 'the service did not answer';
    }
  }
  return out;
}

// Everything that moves recordings along, one caller at a time. Null when
// another is already at it.
export const tendRecordings = (now = Date.now()) =>
  oneAtATime(async () => {
    const events = await look(now);
    const imports = await settleImports(now);
    const told = await sendFollowUps({ now });
    return { events, imports, told };
  });

// The same, from an ordinary visit to the homepage or the events page: at most
// every five minutes, and only with something to wait for. The daily job alone would
// leave a Sunday morning's recording until Tuesday.
export async function tendInPassing({ events = [], imports = 0 }, now = Date.now()) {
  if (!imports && !events.some((event) => isDue(event, now))) return;
  if ((await db().set(k('recordings_looked'), 'yes', { nx: true, ex: 300 })) !== 'OK') return;
  await tendRecordings(now).catch((err) => console.error('Could not tend the recordings:', err));
}
