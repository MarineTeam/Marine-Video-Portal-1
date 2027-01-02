// The prayer wall. Off until staff turn it on.
//
//   prayers       hash, id -> JSON { id, email, name, anon, groupId, text, at, answer, answeredAt, reported }
//   prayed:<id>   set of emails who said they prayed
//
// A request is for one group or for everyone who can sign in. "Without my name"
// keeps the name from every page and every member of staff who uses them, but
// the record still holds who wrote it, so that they can edit or delete it: the
// form says so. An address is never in an answer, and who prayed is never
// shown, only how many.
import { ctxForEmail, db, k, moderatorEmails, sendPush, staffCtxForEmail } from '../portal';
import { settingsOf } from './settings';
import { cleanBlock, inBatches, isId, newId, parseRecord } from './util';

const KEY = () => k('prayers');
const prayedKey = (id) => k(`prayed:${id}`);
const MAX_KEPT = 1000;
export const MAX_TEXT = 1000;

export const prayerOn = async () => (await settingsOf('prayer')).on === true;

// Newest first.
export async function listPrayers() {
  return Object.values((await db().hgetall(KEY())) || {})
    .map(parseRecord)
    .filter((p) => isId(p?.id) && typeof p.text === 'string')
    .sort((a, b) => b.at - a.at);
}
export async function getPrayer(id) {
  return isId(id) ? parseRecord(await db().hget(KEY(), id)) : null;
}
const save = (prayer) => db().hset(KEY(), { [prayer.id]: JSON.stringify(prayer) });

export const canSee = (prayer, { email, groupIds, moderates }) =>
  prayer.email === email || moderates || !prayer.groupId || groupIds.map(String).includes(prayer.groupId);

// Moderating covers every group, so staff limited to some groups do not.
export async function moderates(ctx) {
  if (!ctx.staff) return false;
  const staff = await staffCtxForEmail(ctx.email);
  return staff.can('commentsManage') && !staff.scoped;
}

export async function addPrayer({ email, name, anon, groupId, text }, now = Date.now()) {
  const clean = cleanBlock(text, MAX_TEXT);
  if (!clean) return null;
  const prayer = { id: newId('p', now), email, name: anon ? '' : name, anon, groupId, text: clean, at: now };
  await save(prayer);
  if (Number(await db().hlen(KEY())) > MAX_KEPT + 50) {
    for (const old of (await listPrayers()).slice(MAX_KEPT)) await deletePrayer(old.id);
  }
  return prayer;
}
export async function deletePrayer(id) {
  await db().hdel(KEY(), id);
  await db().del(prayedKey(id));
}

export const setPrayed = (id, email, on) => (on ? db().sadd(prayedKey(id), email) : db().srem(prayedKey(id), email));
export async function prayedFor(ids, email) {
  const rows = await inBatches(ids, 20, async (id) => {
    const [count, mine] = await Promise.all([db().scard(prayedKey(id)), db().sismember(prayedKey(id), email)]);
    return { count: Number(count) || 0, mine: Boolean(Number(mine)) };
  });
  return rows.map((r) => r.value || { count: 0, mine: false });
}

// Shared by whoever asked. Those who prayed are told, if they may still see it.
export async function answerPrayer(prayer, text, now = Date.now()) {
  const answer = cleanBlock(text, MAX_TEXT);
  await save({ ...prayer, answer, answeredAt: answer ? now : null });
  if (!answer || prayer.answer) return;
  try {
    const people = ((await db().smembers(prayedKey(prayer.id))) || []).map(String).filter((e) => e !== prayer.email);
    const may = await inBatches(people.slice(0, 200), 8, async (email) => {
      const ctx = await ctxForEmail(email);
      return ctx && canSee(prayer, ctx) ? email : null;
    });
    const emails = may.map((r) => r.value).filter(Boolean);
    await sendPush(emails, { title: 'A prayer you prayed was answered', body: answer.slice(0, 120), url: '/prayer' });
  } catch (err) {
    console.error('Could not tell people about an answered prayer:', err);
  }
}

export async function reportPrayer(prayer, by) {
  await save({ ...prayer, reported: true });
  try {
    const emails = await inBatches((await moderatorEmails()).filter((e) => e !== by), 5, async (email) => ({
      email,
      yes: await moderates({ email, staff: true }),
    }));
    await sendPush(
      emails.filter((r) => r.value?.yes).map((r) => r.value.email),
      { title: 'A prayer request was reported', body: prayer.text.slice(0, 120), url: '/prayer' }
    );
  } catch (err) {
    console.error('Could not send a report notification:', err);
  }
}
export const keepPrayer = (prayer) => save({ ...prayer, reported: false });

export async function forgetPrayers(email) {
  for (const prayer of await listPrayers()) {
    if (prayer.email === email) await deletePrayer(prayer.id);
    else await db().srem(prayedKey(prayer.id), email);
  }
}
export async function forgetGroupPrayers(groupId) {
  for (const prayer of await listPrayers()) if (prayer.groupId === groupId) await deletePrayer(prayer.id);
}
