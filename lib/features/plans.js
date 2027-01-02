// Bible reading plans: passages by day, and where each reader has got to.
//
//   plans                  hash, id -> JSON { id, title, description, days: ['John 3'] }
//   plan_progress:<email>  hash, plan id -> JSON { started, done: [day index] }
//   plan_reminders         hash, email -> 'push' or 'email'
//
// A plan has no dates of its own: each person is on the first day they have not
// ticked, and can see how that compares with a day at a time since they began.
// The portal holds no Bible text; each passage links to one.
import { allNotes, db, k } from '../portal';
import { parseReferences, referencesOverlap } from '../scripture';
import { parseDays } from './planRules';
import { spokenRefs } from './spokenStore';
import { cleanBlock, cleanLine, isId, newId, parseRecord } from './util';

const PLANS = () => k('plans');
const REMIND = () => k('plan_reminders');
export const planProgressKey = (email) => k(`plan_progress:${email}`);
export const MAX_PLANS = 50;

// -> { ok, plan } or { ok: false, error }
export function cleanPlan(input) {
  const title = cleanLine(input?.title, 120);
  if (!title) return { ok: false, error: 'Give the plan a title' };
  const { days, bad, tooMany } = parseDays(typeof input.days === 'string' ? input.days : '');
  if (bad.length) return { ok: false, error: `No passage could be read on line ${bad.slice(0, 5).join(', ')}` };
  if (!days.length) return { ok: false, error: 'Write a passage for each day, one day to a line' };
  if (tooMany) return { ok: false, error: 'That is too many days' };
  return { ok: true, plan: { title, description: cleanBlock(input.description, 1000), days } };
}
function parse(raw) {
  const value = parseRecord(raw);
  if (!isId(value?.id) || !Array.isArray(value.days)) return null;
  return {
    id: value.id,
    title: String(value.title || ''),
    description: String(value.description || ''),
    days: value.days.filter((d) => typeof d === 'string'),
  };
}
export async function listPlans() {
  return Object.values((await db().hgetall(PLANS())) || {})
    .map(parse)
    .filter(Boolean)
    .sort((a, b) => a.title.localeCompare(b.title));
}
export const getPlan = async (id) => (isId(id) ? parse(await db().hget(PLANS(), id)) : null);
export async function savePlan(fields, id = null) {
  if (id && !(await getPlan(id))) return { ok: false, error: 'That plan no longer exists' };
  if (!id && Number(await db().hlen(PLANS())) >= MAX_PLANS) return { ok: false, error: `There can be at most ${MAX_PLANS} plans` };
  const plan = { id: id || newId('r'), ...fields };
  await db().hset(PLANS(), { [plan.id]: JSON.stringify(plan) });
  return { ok: true, plan };
}
export const deletePlan = (id) => db().hdel(PLANS(), id);

// --- A reader ---------------------------------------------------------------

function parseProgress(raw) {
  const value = parseRecord(raw);
  if (typeof value?.started !== 'string') return null;
  const done = (Array.isArray(value.done) ? value.done : []).filter((n) => Number.isInteger(n) && n >= 0);
  return { started: value.started, done: [...new Set(done)].sort((a, b) => a - b) };
}
// plan id -> { started, done }
export async function planProgressOf(email) {
  const raw = (await db().hgetall(planProgressKey(email))) || {};
  return Object.fromEntries(Object.entries(raw).map(([id, v]) => [id, parseProgress(v)]).filter(([, v]) => v));
}
const saveProgress = (email, id, mine) => db().hset(planProgressKey(email), { [id]: JSON.stringify(mine) });
export async function joinPlan(email, id, now = Date.now()) {
  if ((await planProgressOf(email))[id]) return;
  await saveProgress(email, id, { started: new Date(now).toISOString(), done: [] });
}
export const leavePlan = (email, id) => db().hdel(planProgressKey(email), id);
export async function markDay(email, plan, day, on) {
  const mine = (await planProgressOf(email))[plan.id];
  if (!mine || !Number.isInteger(day) || day < 0 || day >= plan.days.length) return null;
  const done = on ? [...new Set([...mine.done, day])].sort((a, b) => a - b) : mine.done.filter((d) => d !== day);
  await saveProgress(email, plan.id, { ...mine, done });
  return done;
}

// The first day not ticked, or null when every day is.
export function nextDay(plan, mine) {
  const done = new Set(mine.done);
  const day = plan.days.findIndex((_, i) => !done.has(i));
  return day < 0 ? null : day;
}
// How far the calendar has got past the reader, in days; never negative.
export function daysBehind(plan, mine, now = Date.now()) {
  const since = Math.floor((now - Date.parse(mine.started)) / 86400000);
  const done = mine.done.filter((d) => d < plan.days.length).length;
  return Math.max(0, Math.min(since, plan.days.length) - done);
}

export async function setPlanReminder(email, how) {
  if (how === 'push' || how === 'email') await db().hset(REMIND(), { [email]: how });
  else await db().hdel(REMIND(), email);
}
export const planReminderOf = async (email) => {
  const how = await db().hget(REMIND(), email);
  return how === 'push' || how === 'email' ? how : 'off';
};
export const planReminders = async () => (await db().hgetall(REMIND())) || {};
export async function forgetPlanReader(email) {
  await db().hdel(REMIND(), email);
  await db().del(planProgressKey(email));
}

// --- Recordings on a passage ------------------------------------------------

// The given videos that cite any of a day's passages: in the title or notes, or
// said aloud in the recording.
export async function videosOn(videos, day) {
  const wanted = parseReferences(day, { strict: false });
  if (!wanted.length || !videos.length) return [];
  const [notes, spoken] = await Promise.all([allNotes(), spokenRefs(videos.map((v) => v.guid))]);
  return videos.filter((v) =>
    [...parseReferences(`${v.title}\n${notes[v.guid] || ''}`), ...(spoken[v.guid] || [])].some((ref) =>
      wanted.some((w) => referencesOverlap(w, ref))
    )
  );
}
