// Recordings saved on this device, for when there is no connection. Browser
// only: they live in IndexedDB, and the server keeps no record of them.
//
// Saved ones are meant to follow the same access as everything else, as far as
// a file on someone's own device can: each is asked about again whenever there
// is a connection, deleted when the person may no longer have it, and deleted
// anyway when it has not been possible to ask for 30 days.
const KEEP_MS = 30 * 24 * 3600 * 1000;

function open() {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open('portal-downloads', 1);
    request.onupgradeneeded = () => request.result.createObjectStore('items', { keyPath: 'guid' });
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}
async function store(mode, act) {
  const database = await open();
  try {
    return await new Promise((resolve, reject) => {
      const transaction = database.transaction('items', mode);
      const request = act(transaction.objectStore('items'));
      transaction.oncomplete = () => resolve(request.result);
      transaction.onerror = () => reject(transaction.error);
      transaction.onabort = () => reject(transaction.error);
    });
  } finally {
    database.close();
  }
}

// [{ guid, title, kind, type, blob, savedAt, checkedAt }]
export const savedItems = () => store('readonly', (items) => items.getAll());
export const savedItem = (guid) => store('readonly', (items) => items.get(guid));
export const removeSaved = (guid) => store('readwrite', (items) => items.delete(guid));
const put = (item) => store('readwrite', (items) => items.put(item));

// Fetches the file, reporting megabytes so far, and keeps it.
export async function saveForOffline({ guid, title, kind, type, url }, onProgress) {
  const res = await fetch(url);
  if (!res.ok) throw new Error('The file could not be fetched. It may not have been made yet.');
  const total = Number(res.headers.get('content-length')) || 0;
  const reader = res.body.getReader();
  const chunks = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    chunks.push(value);
    size += value.length;
    onProgress(size, total);
  }
  if (total && size < total) throw new Error('The connection was lost before it finished');
  const now = Date.now();
  await put({ guid, title, kind, type, blob: new Blob(chunks, { type }), savedAt: now, checkedAt: now });
}

// Drops what is too old or no longer allowed. Anything but a plain yes or no
// (no connection, signed out) changes nothing.
export async function checkSaved(now = Date.now()) {
  for (const item of await savedItems()) {
    if (now - item.checkedAt > KEEP_MS) {
      await removeSaved(item.guid);
      continue;
    }
    const res = await fetch(`/api/media?${new URLSearchParams({ video: item.guid, for: 'check' })}`).catch(() => null);
    if (res?.status === 404) await removeSaved(item.guid);
    else if (res?.ok) await put({ ...item, checkedAt: now });
  }
  return savedItems();
}

// Asks the service worker to keep the downloads page itself.
export async function keepPageOffline() {
  const worker = (await navigator.serviceWorker?.ready)?.active;
  if (!worker) return;
  const files = [...document.querySelectorAll('script[src], link[rel="stylesheet"]')].map((el) => el.src || el.href);
  worker.postMessage({ type: 'keep-offline', urls: ['/downloads', ...files] });
}
