// A series with a short quiz after some of its parts, and a certificate at the
// end.
//
//   courses                  hash, series id -> JSON { passMark, quizzes }
//   course_results:<email>   hash, '<series>:<video>' -> JSON { score, total, passed, at }
//   certificates             hash, id -> JSON { id, email, name, seriesId, title, at }
//
// Encouragement, not proof: which parts were watched is what the viewer's own
// browser reported, and nobody sees who answered. The questions are marked on
// the server and the right answers are never sent out.
import { db, k } from '../portal';
import { cleanLine, isGuid, isId, newId, parseRecord } from './util';

const COURSES = () => k('courses');
const CERTIFICATES = () => k('certificates');
export const resultsKey = (email) => k(`course_results:${email}`);

// -> { ok, course } or { ok: false, error }
export function cleanCourse(input) {
  const mark = Number(input?.passMark);
  const passMark = Number.isInteger(mark) && mark >= 1 && mark <= 100 ? mark : 70;
  const quizzes = {};
  const given = parseRecord(input?.quizzes) || {};
  for (const [guid, questions] of Object.entries(given).slice(0, 200)) {
    if (!isGuid(guid) || !Array.isArray(questions) || !questions.length) continue;
    if (questions.length > 20) return { ok: false, error: 'A quiz can have at most 20 questions' };
    const list = [];
    for (const raw of questions) {
      const question = cleanLine(raw?.question, 300);
      const options = (Array.isArray(raw?.options) ? raw.options : []).map((option) => cleanLine(option, 200));
      const answer = Number(raw?.answer);
      if (!question) return { ok: false, error: 'Every question needs some words' };
      if (options.length < 2 || options.length > 6 || options.some((option) => !option)) {
        return { ok: false, error: `"${question}" needs two to six answers, none of them empty` };
      }
      if (!Number.isInteger(answer) || answer < 0 || answer >= options.length) {
        return { ok: false, error: `Mark the right answer to "${question}"` };
      }
      list.push({ question, options, answer });
    }
    quizzes[guid] = list;
  }
  return { ok: true, course: { passMark, quizzes } };
}

const parseCourse = (raw) => {
  const value = parseRecord(raw);
  const cleaned = value ? cleanCourse(value) : null;
  return cleaned?.ok ? cleaned.course : null;
};
export const getCourse = async (seriesId) => (isId(seriesId) ? parseCourse(await db().hget(COURSES(), seriesId)) : null);
export async function listCourses() {
  const raw = (await db().hgetall(COURSES())) || {};
  return Object.fromEntries(
    Object.entries(raw).map(([id, value]) => [id, parseCourse(value)]).filter(([, course]) => course)
  );
}
export const saveCourse = (seriesId, course) => db().hset(COURSES(), { [seriesId]: JSON.stringify(course) });
export const deleteCourse = (seriesId) => db().hdel(COURSES(), seriesId);

export async function dropVideoFromCourses(guid) {
  for (const [id, course] of Object.entries(await listCourses())) {
    if (!course.quizzes[guid]) continue;
    const { [guid]: gone, ...quizzes } = course.quizzes;
    if (gone) await saveCourse(id, { ...course, quizzes });
  }
}

// What a viewer is asked: everything but the answers.
export const questionsFor = (quiz) => quiz.map(({ question, options }) => ({ question, options }));

// -> { score, total, passed, wrong: [question numbers from 0] }
export function markQuiz(quiz, answers, passMark) {
  const given = Array.isArray(answers) ? answers : [];
  const wrong = quiz.map((q, i) => (given[i] === q.answer ? -1 : i)).filter((i) => i >= 0);
  const score = quiz.length - wrong.length;
  return { score, total: quiz.length, passed: (score / quiz.length) * 100 >= passMark, wrong };
}

// '<series>:<video>' -> { score, total, passed, at }
export async function resultsOf(email) {
  const raw = (await db().hgetall(resultsKey(email))) || {};
  return Object.fromEntries(Object.entries(raw).map(([field, value]) => [field, parseRecord(value)]).filter(([, v]) => v));
}

// Keeps a pass: trying again for fun cannot lose it.
export async function recordResult(email, seriesId, guid, { score, total, passed }, now = Date.now()) {
  const field = `${seriesId}:${guid}`;
  const before = parseRecord(await db().hget(resultsKey(email), field));
  if (before?.passed && !passed) return;
  await db().hset(resultsKey(email), {
    [field]: JSON.stringify({ score, total, passed, at: new Date(now).toISOString() }),
  });
}

// How one viewer stands. `shown` is series.seriesFor(): only parts they may
// watch count, so a part hidden from them cannot hold a certificate back.
export function courseFor(course, shown, results) {
  const parts = shown.videos.map((video) => {
    const quiz = course.quizzes[video.guid];
    return {
      guid: video.guid,
      finished: video.finished,
      questions: quiz ? quiz.length : 0,
      passed: quiz ? Boolean(results[`${shown.id}:${video.guid}`]?.passed) : true,
    };
  });
  return { passMark: course.passMark, parts, complete: parts.every((part) => part.finished && part.passed) };
}

const parseCertificate = (raw) => {
  const value = parseRecord(raw);
  return isId(value?.id) && typeof value.email === 'string' ? value : null;
};
export const getCertificate = async (id) => (isId(id) ? parseCertificate(await db().hget(CERTIFICATES(), id)) : null);
export async function listCertificates() {
  return Object.values((await db().hgetall(CERTIFICATES())) || {}).map(parseCertificate).filter(Boolean);
}

// One per person per course; asking again corrects the name on it.
export async function giveCertificate({ email, name, seriesId, title }, now = Date.now()) {
  const existing = (await listCertificates()).find((c) => c.email === email && c.seriesId === seriesId);
  const certificate = existing
    ? { ...existing, name }
    : { id: newId('c'), email, name, seriesId, title, at: new Date(now).toISOString() };
  await db().hset(CERTIFICATES(), { [certificate.id]: JSON.stringify(certificate) });
  return certificate;
}

export async function forgetCourseWork(email) {
  await db().del(resultsKey(email));
  const mine = (await listCertificates()).filter((c) => c.email === email).map((c) => c.id);
  if (mine.length) await db().hdel(CERTIFICATES(), ...mine);
}
