// Videos one person might want next, each with the reason.
//
//   grouppicks:<group>   string, JSON { video id: how many members }, 6 hours
//
// Worked out here from what they have watched, the library's tags and series,
// and what their groups watch. Nothing is sent anywhere. What a group watches
// is only ever said as 'popular in your group', and only once three people have
// watched it, so it never points at one person.
import { db, k } from '../portal';
import { tagKey } from './tags';
import { parseRecord } from './util';

const ENOUGH_PEOPLE = 3;
const MAX_MEMBERS = 40;
const DAY = 24 * 3600 * 1000;

// { video id: members who watched it } for one group. `watchingOf` is passed
// in so that this file stays testable without a player's worth of records.
export async function groupFavourites(group, watchingOf) {
  const key = k(`grouppicks:${group.id}`);
  const kept = parseRecord(await db().get(key));
  if (kept) return kept;
  const counts = {};
  const all = await Promise.all(group.members.slice(0, MAX_MEMBERS).map((email) => watchingOf(email)));
  for (const watching of all) {
    const seen = new Set([...Object.keys(watching.masks), ...Object.keys(watching.progress)]);
    for (const guid of seen) if (watching.finished(guid)) counts[guid] = (counts[guid] || 0) + 1;
  }
  const popular = Object.fromEntries(Object.entries(counts).filter(([, n]) => n >= ENOUGH_PEOPLE));
  await db().set(key, JSON.stringify(popular), { ex: 6 * 3600 });
  return popular;
}

// Pure. -> [{ guid, why: { kind, name } }], best first.
//   videos     what they may watch      tags      guid -> { speakers, topics }
//   watching   watchedStore.watchingOf  series    [{ title, videoIds }]
//   popular    guid -> how many in their groups
export function pickFor({ videos, tags, watching, series, popular = {}, most = 12, now = Date.now() }) {
  const visible = new Map(videos.map((v) => [v.guid, v]));
  const started = (guid) => (watching.progress[guid]?.seconds || 0) > 30;
  const fresh = (guid) => visible.has(guid) && !watching.finished(guid) && !started(guid);

  // What they like, counting lately for more.
  const likes = { speakers: new Map(), topics: new Map() };
  for (const video of videos) {
    if (!watching.finished(video.guid) && !started(video.guid)) continue;
    const at = Date.parse(watching.progress[video.guid]?.updatedAt || 0) || 0;
    const weight = now - at < 30 * DAY ? 2 : 1;
    for (const kind of ['speakers', 'topics']) {
      for (const name of tags[video.guid]?.[kind] || []) {
        likes[kind].set(tagKey(name), (likes[kind].get(tagKey(name)) || 0) + weight);
      }
    }
  }

  const scored = new Map();
  const offer = (guid, points, why) => {
    const entry = scored.get(guid) || { guid, score: 0, best: 0, why };
    entry.score += points;
    if (points > entry.best) Object.assign(entry, { best: points, why });
    scored.set(guid, entry);
  };
  for (const item of series) {
    const last = item.videoIds.reduce((at, guid, i) => (watching.finished(guid) ? i : at), -1);
    const next = last < 0 ? null : item.videoIds.slice(last + 1).find(fresh);
    if (next) offer(next, 10, { kind: 'series', name: item.title });
  }
  for (const video of videos.filter((v) => fresh(v.guid))) {
    for (const [kind, points] of [['speakers', 1], ['topics', 1.2]]) {
      for (const name of tags[video.guid]?.[kind] || []) {
        const liked = likes[kind].get(tagKey(name));
        if (liked) offer(video.guid, points * Math.min(liked, 4), { kind, name });
      }
    }
    if (popular[video.guid]) offer(video.guid, Math.min(popular[video.guid], 6) * 0.8, { kind: 'group', name: '' });
    // Breaks ties between equals; being new is not by itself a reason.
    const entry = scored.get(video.guid);
    if (entry && now - Date.parse(video.publishedAt || 0) < 30 * DAY) entry.score += 0.5;
  }
  return [...scored.values()]
    .sort((a, b) => b.score - a.score || a.guid.localeCompare(b.guid))
    .slice(0, most)
    .map(({ guid, why }) => ({ guid, why }));
}
