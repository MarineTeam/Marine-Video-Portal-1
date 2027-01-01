// Required viewing: videos a group is asked to finish by a date.
//
//   assignments   hash, id -> JSON { id, title, note, groupIds, videoIds, due, ... }
//
// Who it applies to is the group's members AT THE TIME OF ASKING, so someone
// added later owes it and someone removed does not. It grants nothing: a video
// a member may not watch is left off their list and shown to staff as such.
import { db, k } from '../portal';
import { cleanBlock, cleanGroupIds, cleanGuids, cleanLine, isId, newId, parseRecord } from './util';
import { isFinished, isStarted, percentPlayed } from './watched';

const KEY = () => k('assignments');
export const MAX_ASSIGNMENTS = 100;

// A calendar date, kept as one. Turning it into an instant would make it a
// different day for half the people reading it.
const isDate = (value) =>
  typeof value === 'string' &&
  /^\d{4}-\d{2}-\d{2}$/.test(value) &&
  new Date(`${value}T00:00:00Z`).toISOString().startsWith(value);

// -> { ok, assignment } or { ok: false, error }
export function cleanAssignment(input) {
  const title = cleanLine(input?.title, 120);
  if (!title) return { ok: false, error: 'Give it a title' };
  const videoIds = cleanGuids(input?.videoIds, 50);
  if (!videoIds.length) return { ok: false, error: 'Add at least one video' };
  const groupIds = cleanGroupIds(input?.groupIds);
  if (!groupIds.length) return { ok: false, error: 'Choose at least one group' };
  let due = null;
  if (input?.due) {
    try {
      if (!isDate(input.due)) throw new Error();
    } catch {
      return { ok: false, error: 'That due date is not a date' };
    }
    due = input.due;
  }
  return { ok: true, assignment: { title, note: cleanBlock(input?.note, 500), groupIds, videoIds, due } };
}

function parse(raw) {
  const value = parseRecord(raw);
  if (!isId(value?.id) || !Array.isArray(value.videoIds) || !Array.isArray(value.groupIds)) return null;
  return {
    id: value.id,
    title: cleanLine(value.title, 120) || 'Untitled',
    note: typeof value.note === 'string' ? value.note : '',
    groupIds: cleanGroupIds(value.groupIds),
    videoIds: cleanGuids(value.videoIds, 50),
    due: typeof value.due === 'string' ? value.due : null,
    createdAt: value.createdAt || null,
  };
}

// Soonest due first, undated last.
export async function listAssignments() {
  const raw = (await db().hgetall(KEY())) || {};
  return Object.values(raw)
    .map(parse)
    .filter(Boolean)
    .sort((a, b) => (a.due || '9999').localeCompare(b.due || '9999') || a.title.localeCompare(b.title));
}

export const getAssignment = async (id) => parse(await db().hget(KEY(), id));

export async function saveAssignment(fields, id = null) {
  const existing = id ? await getAssignment(id) : null;
  if (id && !existing) return { ok: false, error: 'That no longer exists' };
  if (!existing && Number(await db().hlen(KEY())) >= MAX_ASSIGNMENTS) {
    return { ok: false, error: `There can be at most ${MAX_ASSIGNMENTS}; delete an old one first` };
  }
  const assignment = {
    id: existing?.id || newId('a'),
    ...fields,
    createdAt: existing?.createdAt || new Date().toISOString(),
  };
  await db().hset(KEY(), { [assignment.id]: JSON.stringify(assignment) });
  return { ok: true, assignment };
}

export const deleteAssignment = (id) => db().hdel(KEY(), id);

export async function dropVideoFromAssignments(guid) {
  for (const item of await listAssignments()) {
    if (!item.videoIds.includes(guid)) continue;
    const videoIds = item.videoIds.filter((id) => id !== guid);
    if (videoIds.length) await db().hset(KEY(), { [item.id]: JSON.stringify({ ...item, videoIds }) });
    else await db().hdel(KEY(), item.id);
  }
}

// What one viewer owes. `watching` is watchedStore.watchingOf().
export function requiredFor(assignments, groupIds, visibleByGuid, watching) {
  const mine = new Set(groupIds);
  return assignments
    .filter((item) => item.groupIds.some((id) => mine.has(id)))
    .map((item) => {
      const videos = item.videoIds
        .map((guid) => visibleByGuid.get(guid))
        .filter(Boolean)
        .map((video) => ({ guid: video.guid, title: video.title, finished: watching.finished(video.guid) }));
      return {
        id: item.id,
        title: item.title,
        note: item.note,
        due: item.due,
        videos,
        left: videos.filter((v) => !v.finished).length,
      };
    })
    .filter((item) => item.videos.length);
}

// One member's line in the staff report.
export function memberProgress(assignment, visibleGuids, { masks, progress }) {
  const videos = assignment.videoIds.map((guid) => {
    if (!visibleGuids.has(guid)) return { guid, state: 'hidden', percent: 0 };
    const mask = masks[guid];
    const state = isFinished(mask, progress[guid]) ? 'finished' : isStarted(mask, progress[guid]) ? 'started' : 'none';
    return { guid, state, percent: percentPlayed(mask) };
  });
  const owed = videos.filter((v) => v.state !== 'hidden');
  const finished = owed.filter((v) => v.state === 'finished').length;
  return { videos, finished, owed: owed.length, done: owed.length > 0 && finished === owed.length };
}
