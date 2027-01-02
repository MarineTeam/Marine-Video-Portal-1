// What goes with a video or a series: files, links and discussion questions.
//
//   handouts   hash, 'v:<video id>' or 's:<series id>' -> JSON list of
//              { id, kind, title, url | text | name, type, size, parts, got }
//
// Links and questions need nothing else. Files are kept in storage.js, in
// parts, because one request to the host may hold only 4.5 MB. Who may have one
// is who may watch the video (or something in the series), asked every time.
import { db, k } from '../portal';
import { removeFile, storageOn } from './storage';
import { cleanBlock, cleanLine, isGuid, isId, newId, parseRecord } from './util';
import { PART_BYTES } from './handoutRules';

const KEY = () => k('handouts');
export const MAX_PER_TARGET = 20;
export const MAX_FILE = 25 * 1024 * 1024;

// Extension -> what it is served as, and the bytes a real one begins with.
// Nothing here can run as a page on this site; svg and html are left out for
// that reason.
const ZIP = [0x50, 0x4b, 0x03, 0x04];
const TYPES = {
  pdf: ['application/pdf', [0x25, 0x50, 0x44, 0x46]],
  docx: ['application/vnd.openxmlformats-officedocument.wordprocessingml.document', ZIP],
  pptx: ['application/vnd.openxmlformats-officedocument.presentationml.presentation', ZIP],
  xlsx: ['application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', ZIP],
  png: ['image/png', [0x89, 0x50, 0x4e, 0x47]],
  jpg: ['image/jpeg', [0xff, 0xd8, 0xff]],
  jpeg: ['image/jpeg', [0xff, 0xd8, 0xff]],
  txt: ['text/plain; charset=utf-8', []],
};
export const typeOf = (name) => TYPES[String(name).toLowerCase().split('.').pop()] || null;
export const looksLike = (name, bytes) => {
  const type = typeOf(name);
  return Boolean(type) && type[1].every((byte, i) => bytes[i] === byte);
};

// { video } or { series } -> the field it is kept under, or null.
export function targetOf({ video, series }) {
  if (isGuid(video)) return `v:${video}`;
  return isId(series) ? `s:${series}` : null;
}

// -> { ok, handout } or { ok: false, error }
export function cleanHandout(input) {
  const title = cleanLine(input?.title, 120);
  if (!title) return { ok: false, error: 'Give it a title' };
  if (input.kind === 'questions') {
    const text = cleanBlock(input.text, 5000);
    return text ? { ok: true, handout: { kind: 'questions', title, text } } : { ok: false, error: 'Write the questions' };
  }
  if (input.kind === 'link') {
    let url;
    try {
      url = new URL(cleanLine(input.url, 1000));
    } catch {
      return { ok: false, error: 'That is not a web address' };
    }
    if (url.protocol !== 'https:' || url.username || url.password) {
      return { ok: false, error: 'Use an address beginning with https://' };
    }
    return { ok: true, handout: { kind: 'link', title, url: url.toString() } };
  }
  if (input.kind !== 'file') return { ok: false, error: 'Choose what to add' };
  if (!storageOn()) return { ok: false, error: 'File storage is not set up yet; add a link instead' };
  const name = cleanLine(input.name, 150).replace(/[\\/"<>:|?*]/g, '_');
  if (!typeOf(name)) return { ok: false, error: `Use one of these: ${Object.keys(TYPES).join(', ')}` };
  const size = Number(input.size);
  if (!Number.isInteger(size) || size < 1 || size > MAX_FILE) return { ok: false, error: 'Files can be up to 25 MB' };
  return { ok: true, handout: { kind: 'file', title, name, size, parts: Math.ceil(size / PART_BYTES), got: 0 } };
}

const parseList = (raw) => {
  const list = parseRecord(raw);
  return Array.isArray(list) ? list.filter((item) => isId(item?.id) && typeof item.title === 'string') : [];
};
export const isReady = (item) => item.kind !== 'file' || item.got === item.parts;

export const handoutsOn = async (target) => parseList(await db().hget(KEY(), target));
const write = (target, list) =>
  list.length ? db().hset(KEY(), { [target]: JSON.stringify(list) }) : db().hdel(KEY(), target);

// Several targets at once: [{ target, ...handout }], only what is complete.
export async function readyHandouts(targets) {
  if (!targets.length) return [];
  const raw = (await db().hmget(KEY(), ...targets)) || {};
  return targets.flatMap((target) =>
    parseList(raw[target])
      .filter(isReady)
      .map(({ id, kind, title, url, text, name, size }) => ({ target, id, kind, title, url, text, name, size }))
  );
}

export async function addHandout(target, handout) {
  const list = await handoutsOn(target);
  if (list.length >= MAX_PER_TARGET) return { ok: false, error: `There can be at most ${MAX_PER_TARGET}` };
  const item = { id: newId('h'), ...handout };
  await write(target, [...list, item]);
  return { ok: true, handout: item };
}

// Records that the next part arrived. Parts come one at a time, in order.
export async function gotPart(target, id, part) {
  const list = await handoutsOn(target);
  await write(target, list.map((item) => (item.id === id ? { ...item, got: part + 1 } : item)));
}

export const partPath = (id, part) => `handouts/${id}/${part}`;

// The files first: a record with no files can be deleted again, files with no
// record could not be found.
export async function deleteHandout(target, id) {
  const list = await handoutsOn(target);
  const item = list.find((h) => h.id === id);
  if (!item) return null;
  if (item.kind === 'file') await removeFile(`handouts/${id}/`);
  await write(target, list.filter((h) => h.id !== id));
  return item;
}

export async function forgetHandouts(target) {
  for (const item of await handoutsOn(target)) await deleteHandout(target, item.id);
}
