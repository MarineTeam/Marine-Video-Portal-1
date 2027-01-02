// Files the portal keeps itself, in a bunny Storage zone: handouts, encrypted
// backups and converted audio. Server only.
//
//   BUNNY_STORAGE_ZONE   the zone's name      BUNNY_STORAGE_KEY   its password
//   BUNNY_STORAGE_HOST   its region's host, storage.bunnycdn.com unless set
//
// Without the first two there is no storage, and whatever needs it says so.
// The key never leaves the server: every upload and download passes through a
// route that has checked who is asking.
import { KEY_PREFIX } from '../portal';

const env = (name) => (process.env[name] || '').trim();
export const storageOn = () => Boolean(env('BUNNY_STORAGE_ZONE') && env('BUNNY_STORAGE_KEY'));

// Portals may share a zone, so each keeps to a folder of its own.
export const storageFolder = () => KEY_PREFIX.replace(/[^a-z0-9]/gi, '') || 'portal';

const PATH = /^[a-z0-9][a-z0-9/._-]{0,200}$/i;
function request(path, init = {}) {
  if (!storageOn()) throw new Error('File storage is not set up');
  if (!PATH.test(path) || path.includes('..')) throw new Error('Bad storage path');
  const host = env('BUNNY_STORAGE_HOST').replace(/^https?:\/\//, '').replace(/\/.*$/, '') || 'storage.bunnycdn.com';
  return fetch(`https://${host}/${encodeURIComponent(env('BUNNY_STORAGE_ZONE'))}/${storageFolder()}/${path}`, {
    ...init,
    headers: { AccessKey: env('BUNNY_STORAGE_KEY'), ...init.headers },
  });
}

export async function putFile(path, bytes) {
  const res = await request(path, { method: 'PUT', headers: { 'Content-Type': 'application/octet-stream' }, body: bytes });
  if (!res.ok) throw new Error(`Storage refused the file (${res.status})`);
}

// The file's bytes, or null when there is none.
export async function getFile(path) {
  const res = await request(path);
  if (res.status === 404) return null;
  if (!res.ok) throw new Error(`Storage did not answer (${res.status})`);
  return Buffer.from(await res.arrayBuffer());
}

// A path ending in '/' is a folder, removed with everything in it.
export async function removeFile(path) {
  const res = await request(path, { method: 'DELETE' });
  if (!res.ok && res.status !== 404) throw new Error(`Storage did not delete the file (${res.status})`);
}

// [{ name, size, at }] in one folder.
export async function listFiles(folder) {
  const res = await request(`${folder}/`);
  if (res.status === 404) return [];
  if (!res.ok) throw new Error(`Storage did not answer (${res.status})`);
  const items = await res.json();
  return (Array.isArray(items) ? items : [])
    .filter((item) => !item.IsDirectory)
    .map((item) => ({ name: String(item.ObjectName), size: Number(item.Length) || 0, at: item.LastChanged || null }));
}
