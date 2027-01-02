// A viewer's own lists of videos, which they may share with a group of theirs.
//
//   playlists:<email>      hash, id -> JSON { id, title, videoIds, groupId, at }
//   groupplaylists:<group> hash, id -> the owner's email
//
// "My list" (lib/mylist.js) is the one everybody has, for saving something to
// come back to; these are named, and there can be several. Sharing gives
// nobody a video they could not watch: whoever opens one is shown what of it
// they may see. A group here is one with a page (groupSpaces.js), since that is
// where its members have already been shown its name.
import { db, k } from '../portal';
import { cleanGuids, cleanLine, isGuid, isId, newId, parseRecord } from './util';

export const playlistsKey = (email) => k(`playlists:${email}`);
const sharedKey = (groupId) => k(`groupplaylists:${groupId}`);
export const MAX_PLAYLISTS = 50;
export const MAX_IN_PLAYLIST = 200;
// The one list everybody gets, made the first time it is used. The page shows
// its name in the reader's language.
export const FAVORITES = 'favorites';

function parse(raw) {
  const value = parseRecord(raw);
  if (!isId(value?.id)) return null;
  return {
    id: value.id,
    title: cleanLine(value.title, 80) || 'Untitled',
    videoIds: cleanGuids(value.videoIds, MAX_IN_PLAYLIST),
    groupId: typeof value.groupId === 'string' ? value.groupId : null,
    at: Number(value.at) || 0,
  };
}

// Newest first.
export async function playlistsOf(email) {
  return Object.values((await db().hgetall(playlistsKey(email))) || {})
    .map(parse)
    .filter(Boolean)
    .sort((a, b) => b.at - a.at);
}
export const playlistOf = async (email, id) => (isId(id) ? parse(await db().hget(playlistsKey(email), id)) : null);
const write = (email, list) => db().hset(playlistsKey(email), { [list.id]: JSON.stringify(list) });

// -> { ok, playlist } or { ok: false, error }
export async function createPlaylist(email, rawTitle, videoId = null, now = Date.now()) {
  const title = cleanLine(rawTitle, 80);
  if (!title) return { ok: false, error: 'Give it a name' };
  if (Number(await db().hlen(playlistsKey(email))) >= MAX_PLAYLISTS) {
    return { ok: false, error: `You can have ${MAX_PLAYLISTS} playlists` };
  }
  const playlist = { id: newId('p', now), title, videoIds: isGuid(videoId) ? [videoId] : [], groupId: null, at: now };
  await write(email, playlist);
  return { ok: true, playlist };
}

// Puts a video in the favorites, or takes it out.
export async function setFavorite(email, guid, on, now = Date.now()) {
  const list = (await playlistOf(email, FAVORITES)) || { id: FAVORITES, title: 'Favorites', videoIds: [], groupId: null, at: now };
  const rest = list.videoIds.filter((id) => id !== guid);
  await write(email, { ...list, videoIds: on ? [guid, ...rest].slice(0, MAX_IN_PLAYLIST) : rest });
}

// `patch`: { title, videoIds, groupId }, each optional; groupId null unshares.
// The share is written to the group's index last when adding and first when
// taking away, so the index never points at a list that is not shared.
export async function changePlaylist(email, id, patch) {
  const list = await playlistOf(email, id);
  if (!list) return null;
  const next = { ...list };
  if (patch.title !== undefined) next.title = cleanLine(patch.title, 80) || list.title;
  if (patch.videoIds !== undefined) next.videoIds = cleanGuids(patch.videoIds, MAX_IN_PLAYLIST);
  if (patch.groupId !== undefined) next.groupId = patch.groupId;
  if (list.groupId && list.groupId !== next.groupId) await db().hdel(sharedKey(list.groupId), id);
  await write(email, next);
  if (next.groupId && next.groupId !== list.groupId) await db().hset(sharedKey(next.groupId), { [id]: email });
  return next;
}

export async function deletePlaylist(email, id) {
  const list = await playlistOf(email, id);
  if (!list) return false;
  if (list.groupId) await db().hdel(sharedKey(list.groupId), id);
  await db().hdel(playlistsKey(email), id);
  return true;
}

// What others have shared with a group: [{ owner, ...playlist }]. The list
// itself says whether it is still shared; the index only says where to look.
export async function sharedWith(groupId) {
  const index = (await db().hgetall(sharedKey(groupId))) || {};
  const lists = await Promise.all(
    Object.entries(index).map(async ([id, owner]) => ({ owner: String(owner), ...(await playlistOf(String(owner), id)) }))
  );
  return lists.filter((list) => list.id && list.groupId === groupId).sort((a, b) => b.at - a.at);
}

export async function forgetPlaylists(email) {
  for (const list of await playlistsOf(email)) if (list.groupId) await db().hdel(sharedKey(list.groupId), list.id);
  await db().del(playlistsKey(email));
}
// A closed group page: the lists go back to being their owners' alone.
export async function unshareAll(groupId) {
  for (const list of await sharedWith(groupId)) await changePlaylist(list.owner, list.id, { groupId: null });
  await db().del(sharedKey(groupId));
}
