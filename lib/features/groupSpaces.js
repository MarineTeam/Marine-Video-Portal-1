// A page for a small group: a note from its leader, what it has been asked to
// watch, and a discussion only its members see.
//
//   groupspaces        hash, group id -> JSON { leaders: [email], note, noteAt }
//   groupposts:<id>    hash, post id -> JSON { id, email, name, text, at }
//   display_names      hash, email -> the name its owner goes by here
//
// Membership is the portal's own group membership, asked every time. Leaders
// are appointed by staff who may read the viewer list; they see how the group's
// required viewing is going, by NAME. An address is never sent to anyone, and a
// member with no name recorded yet is counted, not shown.
import { db, k, normalizeEmail } from '../portal';
import { unshareAll } from './playlists';
import { closeRoom } from './together';
import { cleanBlock, newId, parseRecord } from './util';

const SPACES = () => k('groupspaces');
const NAMES = () => k('display_names');
const postsKey = (groupId) => k(`groupposts:${groupId}`);
const MAX_POSTS = 500;
const MAX_LEADERS = 10;

function parseSpace(raw) {
  const value = parseRecord(raw);
  if (!value) return null;
  return {
    leaders: (Array.isArray(value.leaders) ? value.leaders : []).filter((e) => typeof e === 'string'),
    note: typeof value.note === 'string' ? value.note : '',
    noteAt: value.noteAt || null,
  };
}
export const getSpace = async (groupId) => parseSpace(await db().hget(SPACES(), groupId));
// A group's page as its member or leader has it, or null. Adds `leader`.
export async function spaceFor(ctx, groupId) {
  const space = groupId ? await getSpace(groupId) : null;
  const leader = Boolean(space?.leaders.includes(ctx.email));
  return space && (leader || ctx.groupIds.map(String).includes(groupId)) ? { ...space, leader } : null;
}
export async function listSpaces() {
  const raw = (await db().hgetall(SPACES())) || {};
  return Object.fromEntries(Object.entries(raw).map(([id, value]) => [id, parseSpace(value)]).filter(([, s]) => s));
}
const saveSpace = (groupId, space) => db().hset(SPACES(), { [groupId]: JSON.stringify(space) });

export const cleanLeaders = (list) =>
  [...new Set((Array.isArray(list) ? list : []).map((e) => (typeof e === 'string' ? normalizeEmail(e) : '')))]
    .filter(Boolean)
    .slice(0, MAX_LEADERS);

export async function openSpace(groupId, leaders) {
  await saveSpace(groupId, { ...((await getSpace(groupId)) || { note: '', noteAt: null }), leaders });
}
export async function setNote(groupId, text, now = Date.now()) {
  const space = await getSpace(groupId);
  await saveSpace(groupId, { ...space, note: cleanBlock(text, 2000), noteAt: new Date(now).toISOString() });
}
// Closing a space, or deleting its group, deletes what was said in it.
export async function forgetSpace(groupId) {
  await unshareAll(groupId);
  await closeRoom(groupId);
  await db().hdel(SPACES(), groupId);
  await db().del(postsKey(groupId));
}

// Oldest first.
export async function postsIn(groupId) {
  return Object.values((await db().hgetall(postsKey(groupId))) || {})
    .map(parseRecord)
    .filter((post) => typeof post?.text === 'string' && typeof post.id === 'string')
    .sort((a, b) => a.at - b.at);
}
export async function addPost(groupId, { email, name, text }, now = Date.now()) {
  const clean = cleanBlock(text, 2000);
  if (!clean) return null;
  const post = { id: newId('g', now), email, name, text: clean, at: now };
  await db().hset(postsKey(groupId), { [post.id]: JSON.stringify(post) });
  // Keeps the newest, a little past the limit so this is not done every time.
  if (Number(await db().hlen(postsKey(groupId))) > MAX_POSTS + 50) {
    const old = (await postsIn(groupId)).slice(0, -MAX_POSTS).map((p) => p.id);
    if (old.length) await db().hdel(postsKey(groupId), ...old);
  }
  return post;
}
export const deletePost = (groupId, id) => db().hdel(postsKey(groupId), id);

export const rememberName = (email, name) => db().hset(NAMES(), { [email]: name });
export async function namesOf(emails) {
  if (!emails.length) return {};
  const raw = (await db().hmget(NAMES(), ...emails)) || {};
  return Object.fromEntries(emails.filter((e) => raw[e]).map((e) => [e, String(raw[e])]));
}

// Everything a removed viewer said in a group, and their place in leading one.
export async function forgetGroupMember(email) {
  await db().hdel(NAMES(), email);
  for (const [id, space] of Object.entries(await listSpaces())) {
    if (space.leaders.includes(email)) {
      await saveSpace(id, { ...space, leaders: space.leaders.filter((e) => e !== email) });
    }
    const mine = (await postsIn(id)).filter((post) => post.email === email).map((post) => post.id);
    if (mine.length) await db().hdel(postsKey(id), ...mine);
  }
}
