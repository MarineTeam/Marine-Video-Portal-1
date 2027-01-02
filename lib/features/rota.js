// Who serves at each event.
//
//   rota:<event>            hash
//     roles                 JSON [{ id, name, need }]
//     <role id>:<email>     JSON { state: 'asked' | 'yes' | 'no', swap, by, at }
//   rota_reminded:<event>   set of emails reminded
//
// A person is shown where they serve and with whom by name, and never anybody's
// address. Someone who offers their place keeps it until another takes it.
import { ctxForEmail, db, k } from '../portal';
import { tellAbout } from './liveFollow';
import { phaseOf } from './live';
import { listEvents } from './liveStore';
import { cleanLine, inBatches, isId, newId, parseRecord } from './util';

const rotaKey = (id) => k(`rota:${id}`);
const remindedKey = (id) => k(`rota_reminded:${id}`);
const MAX_ROLES = 30;
const REMIND_MS = 3 * 24 * 3600 * 1000;

// { roles, people: [{ roleId, email, state, swap, by, at }] }
export async function rotaOf(eventId) {
  const raw = (await db().hgetall(rotaKey(eventId))) || {};
  const roles = parseRecord(raw.roles);
  const people = [];
  for (const [field, value] of Object.entries(raw)) {
    const at = field.indexOf(':');
    const entry = at > 0 ? parseRecord(value) : null;
    if (entry) people.push({ ...entry, swap: entry.swap === true, roleId: field.slice(0, at), email: field.slice(at + 1) });
  }
  return { roles: Array.isArray(roles) ? roles : [], people };
}

// -> { ok, roles } or { ok: false, error }. A role already there keeps its id,
// and so its people.
export function cleanRoles(input, before = []) {
  const roles = [];
  for (const row of Array.isArray(input) ? input : []) {
    const name = cleanLine(row?.name, 60);
    if (!name) continue;
    const need = Number(row.need || 1);
    if (!Number.isInteger(need) || need < 1 || need > 200) return { ok: false, error: `How many are needed for "${name}"?` };
    if (roles.some((r) => r.name.toLowerCase() === name.toLowerCase())) return { ok: false, error: `"${name}" is there twice` };
    const old = before.find((r) => r.id === row.id);
    roles.push({ id: old && !roles.some((r) => r.id === old.id) ? old.id : newId('r'), name, need });
  }
  return roles.length > MAX_ROLES ? { ok: false, error: `There can be at most ${MAX_ROLES} roles` } : { ok: true, roles };
}

export async function saveRoles(eventId, roles) {
  const { people } = await rotaOf(eventId);
  const gone = people.filter((p) => !roles.some((r) => r.id === p.roleId)).map((p) => `${p.roleId}:${p.email}`);
  await db().hset(rotaKey(eventId), { roles: JSON.stringify(roles) });
  if (gone.length) await db().hdel(rotaKey(eventId), ...gone);
}

const put = (eventId, { roleId, email, ...entry }) =>
  db().hset(rotaKey(eventId), { [`${roleId}:${email}`]: JSON.stringify(entry) });
export const removeFrom = (eventId, roleId, email) => db().hdel(rotaKey(eventId), `${roleId}:${email}`);

export async function askToServe(event, role, email, by, now = Date.now()) {
  const { people } = await rotaOf(event.id);
  if (people.some((p) => p.roleId === role.id && p.email === email && p.state !== 'no')) return false;
  await put(event.id, { roleId: role.id, email, state: 'asked', swap: false, by, at: now });
  await tellAbout(email, event, { subject: 'Can you serve?', line: 'You have been asked to serve. Say whether you can:', path: '/serving' }).catch(() => {});
  return true;
}

export const upcoming = async (now = Date.now()) => (await listEvents()).filter((e) => phaseOf(e, now) !== 'over');

// Every rota still to come, once: [{ event, roles, people }]
export async function rotasAhead(now = Date.now()) {
  const events = await upcoming(now);
  const rotas = await inBatches(events, 8, async (event) => ({ event, ...(await rotaOf(event.id)) }));
  for (const row of rotas) if (row.error) throw row.error;
  return rotas.map((r) => r.value).filter((r) => r.roles.length);
}

// The names of the roles someone has said yes to, at any event.
export async function servesAs(email) {
  const rotas = await inBatches(await listEvents(), 8, (event) => rotaOf(event.id));
  const names = new Set();
  for (const { value } of rotas) {
    for (const p of value?.people || []) {
      if (p.email === email && p.state === 'yes') names.add(value.roles.find((r) => r.id === p.roleId)?.name.toLowerCase());
    }
  }
  return names;
}

// One person's answer. -> the entry as it was, or null when they are not on it.
export async function respond(event, roleId, email, patch, now = Date.now()) {
  const mine = (await rotaOf(event.id)).people.find((p) => p.roleId === roleId && p.email === email);
  if (!mine) return null;
  await put(event.id, { ...mine, ...patch, at: now });
  return mine;
}

// Taking a place somebody offered. Deleting their entry is what claims it, so
// two people cannot both take it. -> the entry taken, or null.
export async function takePlace(event, roleId, email, now = Date.now()) {
  const { people } = await rotaOf(event.id);
  if (people.some((p) => p.roleId === roleId && p.email === email && p.state !== 'no')) return null;
  for (const offer of people.filter((p) => p.roleId === roleId && p.swap && p.state === 'yes' && p.email !== email)) {
    if (Number(await removeFrom(event.id, roleId, offer.email)) !== 1) continue;
    await put(event.id, { roleId, email, state: 'yes', swap: false, by: offer.by, at: now });
    return offer;
  }
  return null;
}

// About three days before, to whoever said yes or has not answered.
export async function sendRotaReminders({ now = Date.now(), budgetMs = 10000 } = {}) {
  const started = Date.now();
  let sent = 0;
  for (const { event, people } of await rotasAhead(now)) {
    const left = Date.parse(event.startsAt) - now;
    if (left < 0 || left > REMIND_MS) continue;
    const emails = [...new Set(people.filter((p) => p.state !== 'no').map((p) => p.email))];
    const results = await inBatches(emails, 4, async (email) => {
      if (Date.now() - started > budgetMs || !(await ctxForEmail(email))) return false;
      if (Number(await db().sadd(remindedKey(event.id), email)) !== 1) return false;
      await db().expire(remindedKey(event.id), 14 * 24 * 3600);
      const ok = await tellAbout(email, event, { subject: 'You are serving soon', line: 'You are down to serve in the next few days. See the details, or offer your place:', path: '/serving' });
      if (!ok) await db().srem(remindedKey(event.id), email);
      return ok;
    });
    sent += results.filter((r) => r.value).length;
  }
  return sent;
}

export const forgetRota = (eventId) => db().del(rotaKey(eventId), remindedKey(eventId));
export async function forgetServer(email) {
  for (const event of await listEvents()) {
    const mine = (await rotaOf(event.id)).people.filter((p) => p.email === email);
    if (mine.length) await db().hdel(rotaKey(event.id), ...mine.map((p) => `${p.roleId}:${email}`));
    await db().srem(remindedKey(event.id), email);
  }
}
export const isRole = (rota, id) => (isId(id) && rota.roles.find((r) => r.id === id)) || null;
