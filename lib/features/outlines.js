//   note_outlines             hash, video id -> JSON { text, at }
//   outline_answers:<email>   hash, video id -> JSON { answers: { gap's name: text }, extra, at }
//
// What a person fills in is theirs, like their private notes: nobody else can
// read it here, and it is deleted with them.
import { db, k } from '../portal';
import { blanksOf, cleanAnswer, outlineLines } from './outlineRules';
import { cleanBlock, parseRecord } from './util';

const KEY = () => k('note_outlines');
const answersKey = (email) => k(`outline_answers:${email}`);

export async function outlineText(guid) {
  const record = parseRecord(await db().hget(KEY(), guid));
  return typeof record?.text === 'string' ? record.text : '';
}
export const hasOutline = async (guid) => Boolean(Number(await db().hexists(KEY(), guid)));
export const outlinedVideos = async () => ((await db().hkeys(KEY())) || []).map(String);
export const saveOutline = (guid, text, now = Date.now()) =>
  text ? db().hset(KEY(), { [guid]: JSON.stringify({ text, at: now }) }) : db().hdel(KEY(), guid);
export const forgetOutline = (guid) => db().hdel(KEY(), guid);

const answersOf = async (email, guid) => parseRecord(await db().hget(answersKey(email), guid));

// -> { lines, answers, extra } for one person, or null when there is none.
export async function outlineFor(email, guid) {
  const text = await outlineText(guid);
  if (!text) return null;
  const mine = await answersOf(email, guid);
  return {
    lines: outlineLines(text),
    answers: blanksOf(text).map(({ key }) => (mine?.answers && Object.hasOwn(mine.answers, key) ? String(mine.answers[key]) : '')),
    extra: typeof mine?.extra === 'string' ? mine.extra : '',
  };
}
export async function saveAnswers(email, guid, answers, extra, now = Date.now()) {
  const text = await outlineText(guid);
  if (!text) return false;
  const list = Array.isArray(answers) ? answers : [];
  const kept = {};
  blanksOf(text).forEach(({ key }, i) => {
    const answer = cleanAnswer(list[i]);
    if (answer) kept[key] = answer;
  });
  const record = { answers: kept, extra: cleanBlock(extra, 5000), at: now };
  if (!Object.keys(kept).length && !record.extra) await db().hdel(answersKey(email), guid);
  else await db().hset(answersKey(email), { [guid]: JSON.stringify(record) });
  return true;
}
export const wordsOf = async (guid) => blanksOf(await outlineText(guid)).map(({ word }) => word);
export const forgetAnswers = (email) => db().del(answersKey(email));
