// Questions and polls at a live event.
//
//   live_questions:<event>  hash, id -> JSON { id, email, name, text, at, state }
//   live_polls:<event>      hash, id -> JSON { id, question, options, open, at }
//   live_votes:<event>      hash, '<id>|<email>' -> '1', or the option chosen
//   live_tally:<event>      sorted set, '<question>' or '<poll>:<option>' -> votes
//
// The tally is kept beside the votes so that the page, which asks every few
// seconds, reads a total rather than everyone's vote. HSETNX decides who has
// voted, so a second press cannot count twice. All expire a month after the
// last thing said.
import { db, k } from '../portal';
import { cleanBlock, cleanLine, isId, newId, parseRecord } from './util';
import { listEvents } from './liveStore';

const KEEP = 30 * 24 * 3600;
const MAX_QUESTIONS = 300;
const MAX_POLLS = 20;
const names = ['live_questions', 'live_polls', 'live_votes', 'live_tally'];
const [Q, P, V, T] = names.map((name) => (id) => k(`${name}:${id}`));

const records = async (key) => Object.values((await db().hgetall(key)) || {}).map(parseRecord).filter((r) => isId(r?.id));
async function put(key, record) {
  await db().hset(key, { [record.id]: JSON.stringify(record) });
  await db().expire(key, KEEP);
}
const one = async (key, id) => (isId(id) ? parseRecord(await db().hget(key, id)) : null);

export async function askAt(event, { email, name, text }, now = Date.now()) {
  const clean = cleanBlock(text, 400);
  if (!clean) return { ok: false, error: 'Write something first' };
  if (Number(await db().hlen(Q(event))) >= MAX_QUESTIONS) return { ok: false, error: 'There are enough questions for now' };
  const question = { id: newId('q', now), email, name, text: clean, at: now, state: 'open' };
  await put(Q(event), question);
  return { ok: true, question };
}
export const questionAt = (event, id) => one(Q(event), id);
export const setQuestion = (event, question, state) => put(Q(event), { ...question, state });
async function dropVotes(event, id, members) {
  const fields = ((await db().hkeys(V(event))) || []).map(String).filter((f) => f.startsWith(`${id}|`));
  if (fields.length) await db().hdel(V(event), ...fields);
  await db().zrem(T(event), ...members);
}
export async function dropQuestion(event, id) {
  await db().hdel(Q(event), id);
  await dropVotes(event, id, [id]);
}

// -> { ok, poll } or { ok: false, error }
export async function openPoll(event, { question, options }, now = Date.now()) {
  const clean = cleanLine(question, 200);
  const choices = [...new Set((Array.isArray(options) ? options : []).map((o) => cleanLine(o, 100)).filter(Boolean))];
  if (!clean) return { ok: false, error: 'Write the question' };
  if (choices.length < 2 || choices.length > 8) return { ok: false, error: 'Give between two and eight answers' };
  if (Number(await db().hlen(P(event))) >= MAX_POLLS) return { ok: false, error: `There can be at most ${MAX_POLLS} polls` };
  const poll = { id: newId('o', now), question: clean, options: choices, open: true, at: now };
  await put(P(event), poll);
  return { ok: true, poll };
}
export const pollAt = (event, id) => one(P(event), id);
export const setPollOpen = (event, poll, open) => put(P(event), { ...poll, open });
export async function dropPoll(event, poll) {
  await db().hdel(P(event), poll.id);
  await dropVotes(event, poll.id, poll.options.map((_, i) => `${poll.id}:${i}`));
}

async function count(event, member, by) {
  await db().zincrby(T(event), by, member);
  await db().expire(T(event), KEEP);
  await db().expire(V(event), KEEP);
}
export async function voteFor(event, id, email, on) {
  const field = `${id}|${email}`;
  if (on && Number(await db().hsetnx(V(event), field, '1')) === 1) await count(event, id, 1);
  if (!on && Number(await db().hdel(V(event), field)) === 1) await count(event, id, -1);
}
// One answer each, which stays.
export async function answerPoll(event, poll, email, option) {
  if (!Number.isInteger(option) || option < 0 || option >= poll.options.length) return false;
  if (Number(await db().hsetnx(V(event), `${poll.id}|${email}`, String(option))) === 1) await count(event, `${poll.id}:${option}`, 1);
  return true;
}

// What one person is shown. Hosts also see what was hidden. A poll's totals
// come after answering it, or once it is closed, so nobody is led by them.
export async function asking(event, { email, host }) {
  const [questions, polls, flat] = await Promise.all([
    records(Q(event)),
    records(P(event)),
    db().zrange(T(event), 0, -1, { withScores: true }),
  ]);
  if (!questions.length && !polls.length) return { questions: [], polls: [] };
  const tally = {};
  for (let i = 0; i < (flat || []).length; i += 2) tally[String(flat[i])] = Number(flat[i + 1]);
  const shown = questions.filter((q) => host || q.state !== 'hidden');
  const fields = [...shown, ...polls].map((r) => `${r.id}|${email}`);
  const mine = (fields.length && (await db().hmget(V(event), ...fields))) || {};
  return {
    questions: shown
      .map((q) => ({
        id: q.id,
        name: q.name,
        text: q.text,
        state: q.state,
        votes: tally[q.id] || 0,
        voted: mine[`${q.id}|${email}`] != null,
        mine: q.email === email,
        at: q.at,
      }))
      .sort((a, b) => (a.state === 'open' ? 0 : 1) - (b.state === 'open' ? 0 : 1) || b.votes - a.votes || a.at - b.at),
    polls: polls
      .sort((a, b) => b.at - a.at)
      .map((p) => {
        const answer = mine[`${p.id}|${email}`];
        const answered = answer != null ? Number(answer) : null;
        const counts = p.options.map((_, i) => tally[`${p.id}:${i}`] || 0);
        return { id: p.id, question: p.question, options: p.options, open: p.open, answered, counts: host || !p.open || answered !== null ? counts : null };
      }),
  };
}

export const forgetAsking = (event) => db().del(Q(event), P(event), V(event), T(event));
export async function forgetAsker(email) {
  for (const { id } of await listEvents()) {
    const fields = ((await db().hkeys(V(id))) || []).map(String).filter((f) => f.slice(f.indexOf('|') + 1) === email);
    for (const field of fields) {
      const what = field.slice(0, field.indexOf('|'));
      const choice = await db().hget(V(id), field);
      await db().hdel(V(id), field);
      await db().zincrby(T(id), -1, what.startsWith('o') ? `${what}:${choice}` : what);
    }
    for (const q of await records(Q(id))) if (q.email === email) await dropQuestion(id, q.id);
  }
}
