// Publishing videos. What the entries mean is in reviewRules.js, and each
// portal's own group check (lib/groups.js or lib/roles.js) is what enforces it.
import { ctxForEmail, db, k, listViewers, loadReview, sendPush, visibleVideo, watchHref } from '../portal';
import { isOn } from './reviewRules';
import { inBatches } from './util';

const KEY = () => k('review');

export async function setReview(on, now = Date.now()) {
  const review = await loadReview();
  if (review.unreadable) throw new Error('The publishing settings could not be read');
  if (isOn(review) === on) return;
  const periods = on
    ? [...review.periods, [now, null]]
    : review.periods.map(([from, to]) => [from, to === null ? now : to]);
  await db().hset(KEY(), { guard: '1', periods: JSON.stringify(periods) });
}

const entry = (state, by, groups, now = Date.now()) =>
  JSON.stringify({ state, by, at: new Date(now).toISOString(), ...(groups ? { groups } : {}) });

// To everyone the portal's own groups allow, or to these groups alone.
export const publish = (guid, groups, by) =>
  db().hset(KEY(), { guard: '1', [guid]: groups.length ? entry('groups', by, groups) : entry('all', by) });
export const hide = (guid, by) => db().hset(KEY(), { guard: '1', [guid]: entry('hidden', by) });
export const forgetReview = (guid) => db().hdel(KEY(), guid);

// A recording of an event that was for some groups only. Never over a decision
// somebody has made.
export const limitRecording = (guid, groups) => db().hsetnx(KEY(), guid, entry('groups', 'event', groups));
// Before the file is asked for, so its first moments in the library count as
// "on its way" here.
export const expectRecording = () => db().hset(KEY(), { guard: '1' });

// A notification to the devices of everyone who can now watch it.
export async function announcePublished(video, { budgetMs = 20000 } = {}) {
  const started = Date.now();
  const checked = await inBatches((await listViewers()).map((v) => v.email), 8, async (email) => {
    if (Date.now() - started > budgetMs) return null;
    const ctx = await ctxForEmail(email);
    return ctx && (await visibleVideo(ctx, video.guid)) ? email : null;
  });
  const emails = checked.map((r) => r.value).filter(Boolean);
  await sendPush(emails, { title: 'New video', body: video.title, url: watchHref(video.guid) });
  return emails.length;
}
