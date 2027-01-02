// Videos on their way into the library from somewhere else.
//
//   imports        hash, id -> JSON { id, title, source, eventId, groupIds, details, at, guid, state }
//   imports_busy   string, who is tending them; expires by itself
//
// bunny fetches the file, so nothing passes through this server, and answers
// without saying which video it made. So it is given a title ending in the
// import's own id, looked for under that, and then renamed.
import { db, k, renameVideo } from '../portal';
import { setRecording } from './liveStore';
import { applyDetails } from './prepare';
import { expectRecording, limitRecording } from './review';
import { cleanLine, isId, newId, parseRecord } from './util';
import { fetchVideo, newestVideos, stateOf } from './videoService';

const KEY = () => k('imports');
const DAY = 24 * 3600 * 1000;
const MAX_WAITING = 50;
const tagged = (title, id) => `${title} [${id}]`;

export async function listImports() {
  return Object.values((await db().hgetall(KEY())) || {})
    .map(parseRecord)
    .filter((item) => isId(item?.id))
    .sort((a, b) => b.at - a.at);
}
const write = (item) => db().hset(KEY(), { [item.id]: JSON.stringify(item) });

// An address bunny can fetch: a file at an ordinary https address.
export function fileAddress(raw) {
  try {
    const url = new URL(String(raw || '').trim());
    return url.protocol === 'https:' && !url.username && !url.port && url.hostname.includes('.') ? url.toString() : null;
  } catch {
    return null;
  }
}

// -> { ok, item } or { ok: false, error }. The address is used once and not kept:
// it is usually a link anyone could download with.
export async function startImport({ url, title, source, eventId = null, groupIds = [], details = null }, now = Date.now()) {
  const address = fileAddress(url);
  const name = cleanLine(title, 150);
  if (!address) return { ok: false, error: 'That is not an https address of a file' };
  if (!name) return { ok: false, error: 'Give it a title' };
  const all = await listImports();
  if (all.filter((i) => ['waiting', 'working'].includes(i.state)).length >= MAX_WAITING) {
    return { ok: false, error: 'There are already many on their way. Try again when some have arrived.' };
  }
  const item = { id: newId('i', now), title: name, source, eventId, groupIds, details, at: now, guid: null, state: 'waiting' };
  // Written first: an import nobody recorded could never be renamed.
  await write(item);
  // With its id in its title it counts as on its way, and so is shown to nobody.
  if (groupIds.length) await expectRecording();
  try {
    await fetchVideo(address, tagged(name, item.id));
  } catch (err) {
    console.error('The video service would not fetch a file:', err);
    await db().hdel(KEY(), item.id);
    return { ok: false, error: 'The video service could not fetch that file' };
  }
  return { ok: true, item };
}
export const dropImport = (id) => db().hdel(KEY(), id);

// Looks at each one on its way, once.
export async function settleImports(now = Date.now()) {
  const counts = { arrived: 0, failed: 0, waiting: 0 };
  const all = await listImports();
  for (const old of all.filter((i) => ['done', 'failed'].includes(i.state) && now - i.at > 30 * DAY)) await dropImport(old.id);
  const open = all.filter((i) => ['waiting', 'working'].includes(i.state));
  if (!open.length) return counts;
  const newest = open.some((i) => !i.guid) ? await newestVideos() : [];
  const step = async (item) => {
    if (!item.guid) {
      const found = newest.find((v) => typeof v.title === 'string' && v.title.endsWith(`[${item.id}]`));
      if (found) {
        // Before the title that holds it back goes.
        if (item.groupIds?.length) await limitRecording(found.guid, item.groupIds);
        await renameVideo(found.guid, item.title);
        Object.assign(item, { guid: found.guid, state: 'working' });
        await write(item);
      }
    }
    const state = item.guid ? await stateOf(item.guid) : 'working';
    if (state === 'ready') {
      if (item.details) await applyDetails({ guid: item.guid, title: item.title, length: 0 }, { ...item.details, title: '' });
      if (item.eventId) await setRecording(item.eventId, item.guid);
      await write({ ...item, details: null, state: 'done' });
      counts.arrived += 1;
    } else if (state === 'failed' || now - item.at > 2 * DAY) {
      await write({ ...item, details: null, state: 'failed' });
      counts.failed += 1;
    } else counts.waiting += 1;
  };
  for (const item of open) {
    try {
      await step(item);
    } catch (err) {
      // One that cannot be looked at must not hold up the rest.
      console.error('Could not look at an import:', err);
      if (now - item.at > 2 * DAY) await write({ ...item, details: null, state: 'failed' });
      else counts.waiting += 1;
    }
  }
  return counts;
}

// One at a time: two people looking at once must not both import a recording.
export async function oneAtATime(work) {
  const key = k('imports_busy');
  if ((await db().set(key, `at-${Date.now()}`, { nx: true, ex: 90 })) !== 'OK') return null;
  try {
    return await work();
  } finally {
    await db().del(key);
  }
}
