//   series   hash, series id -> JSON { id, title, description, videoIds, createdAt }
import { db, k } from '../portal';
import { MAX_SERIES, parseSeries } from './series';
import { newId } from './util';

const KEY = () => k('series');

export async function listSeries() {
  const raw = (await db().hgetall(KEY())) || {};
  return Object.values(raw)
    .map(parseSeries)
    .filter(Boolean)
    .sort((a, b) => a.title.localeCompare(b.title));
}

export const getSeries = async (id) => parseSeries(await db().hget(KEY(), id));

// Creates, or replaces when `id` names one that exists.
// -> { ok, series } or { ok: false, error }
export async function saveSeries(fields, id = null) {
  const existing = id ? await getSeries(id) : null;
  if (id && !existing) return { ok: false, error: 'That series no longer exists' };
  if (!existing && Number(await db().hlen(KEY())) >= MAX_SERIES) {
    return { ok: false, error: `There can be at most ${MAX_SERIES} series` };
  }
  const series = {
    id: existing?.id || newId('s'),
    ...fields,
    createdAt: existing?.createdAt || new Date().toISOString(),
  };
  await db().hset(KEY(), { [series.id]: JSON.stringify(series) });
  return { ok: true, series };
}

export const deleteSeries = (id) => db().hdel(KEY(), id);

export async function dropVideoFromSeries(guid) {
  for (const series of await listSeries()) {
    if (!series.videoIds.includes(guid)) continue;
    const next = { ...series, videoIds: series.videoIds.filter((id) => id !== guid) };
    await db().hset(KEY(), { [series.id]: JSON.stringify(next) });
  }
}
