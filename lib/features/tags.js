// Who speaks in a video and what it is about.
//
//   video_tags   hash, video id -> JSON { speakers: [name], topics: [name] }
//   speakers     hash, name in lower case -> JSON { name, bio }
//
// A tag says nothing about access: lists are always built from the videos the
// viewer may watch, so a speaker heard only in hidden ones does not appear.
import { db, k } from '../portal';
import { cleanBlock, cleanLine, parseRecord } from './util';

const TAGS = () => k('video_tags');
const SPEAKERS = () => k('speakers');
export const MAX_TAGS = 10;

export const tagKey = (name) => String(name || '').normalize('NFKC').toLowerCase();

// A list of names, trimmed, without repeats that differ only in capitals.
export function cleanNames(list) {
  const seen = new Map();
  for (const raw of Array.isArray(list) ? list : []) {
    const name = cleanLine(raw, 80);
    if (name && !seen.has(tagKey(name))) seen.set(tagKey(name), name);
  }
  return [...seen.values()].slice(0, MAX_TAGS);
}

const parseTags = (raw) => {
  const value = parseRecord(raw) || {};
  return { speakers: cleanNames(value.speakers), topics: cleanNames(value.topics) };
};
export async function allTags() {
  const raw = (await db().hgetall(TAGS())) || {};
  return Object.fromEntries(Object.entries(raw).map(([guid, value]) => [guid, parseTags(value)]));
}
export const tagsOn = async (guid) => parseTags(await db().hget(TAGS(), guid));
export const forgetTags = (guid) => db().hdel(TAGS(), guid);

async function writeTags(changes) {
  const set = {};
  const gone = [];
  for (const [guid, tags] of Object.entries(changes)) {
    if (tags.speakers.length || tags.topics.length) set[guid] = JSON.stringify(tags);
    else gone.push(guid);
  }
  if (Object.keys(set).length) await db().hset(TAGS(), set);
  if (gone.length) await db().hdel(TAGS(), ...gone);
}

// Adds to and takes from many videos at once, leaving their other tags alone.
export async function changeTags(guids, { add, remove }) {
  const all = await allTags();
  const apply = (now, kind) => {
    const out = new Set(cleanNames(remove?.[kind]).map(tagKey));
    return cleanNames([...now.filter((name) => !out.has(tagKey(name))), ...cleanNames(add?.[kind])]);
  };
  await writeTags(
    Object.fromEntries(
      guids.map((guid) => {
        const now = all[guid] || { speakers: [], topics: [] };
        return [guid, { speakers: apply(now.speakers, 'speakers'), topics: apply(now.topics, 'topics') }];
      })
    )
  );
}

// One name for another everywhere: fixes a spelling, or joins two into one.
export async function renameTag(kind, from, to) {
  const changes = {};
  for (const [guid, tags] of Object.entries(await allTags())) {
    if (!tags[kind].some((name) => tagKey(name) === tagKey(from))) continue;
    changes[guid] = { ...tags, [kind]: cleanNames(tags[kind].map((name) => (tagKey(name) === tagKey(from) ? to : name))) };
  }
  await writeTags(changes);
  if (kind === 'speakers' && tagKey(from) !== tagKey(to)) {
    const bios = await allSpeakers();
    if (bios[tagKey(from)] && !bios[tagKey(to)]) await saveSpeaker(to, bios[tagKey(from)].bio);
    await db().hdel(SPEAKERS(), tagKey(from));
  }
  return Object.keys(changes).length;
}

export async function allSpeakers() {
  const raw = (await db().hgetall(SPEAKERS())) || {};
  return Object.fromEntries(
    Object.entries(raw)
      .map(([key, value]) => [key, parseRecord(value)])
      .filter(([, value]) => typeof value?.name === 'string')
  );
}
export const saveSpeaker = (name, bio) =>
  db().hset(SPEAKERS(), { [tagKey(name)]: JSON.stringify({ name, bio: cleanBlock(bio, 1000) }) });

// [{ name, count }] over the given videos, by name.
export function countNames(videos, kind) {
  const counts = new Map();
  for (const video of videos) {
    for (const name of video[kind]) {
      const entry = counts.get(tagKey(name)) || { name, count: 0 };
      entry.count += 1;
      counts.set(tagKey(name), entry);
    }
  }
  return [...counts.values()].sort((a, b) => a.name.localeCompare(b.name));
}
