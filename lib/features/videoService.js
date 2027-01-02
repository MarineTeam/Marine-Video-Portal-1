// The few calls to bunny.net Stream that the features make themselves: taking a
// video in from an address, asking how one is doing, and captions. Server only.
// The same library and key as lib/bunny.js, which everything else goes through.
import { createHash } from 'node:crypto';

const env = (name) => (process.env[name] || '').trim();

async function call(path, body) {
  const res = await fetch(`https://video.bunnycdn.com/library/${env('BUNNY_LIBRARY_ID')}${path}`, {
    method: body ? 'POST' : 'GET',
    headers: { AccessKey: env('BUNNY_API_KEY'), accept: 'application/json', ...(body ? { 'content-type': 'application/json' } : {}) },
    body: body ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(15000),
  });
  const answer = await res.json().catch(() => null);
  if (!res.ok || answer?.success === false) throw new Error(`bunny ${path.split('?')[0]} answered ${res.status} ${answer?.message || ''}`);
  return answer;
}

// Which library this is, without saying its number: two portals with the same
// mark already have the same videos.
export const libraryMark = () => createHash('sha256').update(`library:${env('BUNNY_LIBRARY_ID')}`).digest('hex').slice(0, 12);

// bunny downloads the file itself. Its answer does not say which video it made,
// which is why the title carries something to find it by (imports.js).
export const fetchVideo = (url, title) => call('/videos/fetch', { url, title });
export const newestVideos = async () => (await call('/videos?page=1&itemsPerPage=100&orderBy=date'))?.items || [];

const STATES = { 4: 'ready', 5: 'failed', 6: 'failed' };
export const stateOf = async (guid) => STATES[(await call(`/videos/${guid}`))?.status] || 'working';

// Replaces the player's captions in one language.
export const putCaptions = (guid, lang, label, vtt) =>
  call(`/videos/${guid}/captions/${encodeURIComponent(lang)}`, { label, captionsFile: Buffer.from(vtt, 'utf8').toString('base64') });
