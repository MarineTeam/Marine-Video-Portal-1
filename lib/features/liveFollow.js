// Messages about an event to the people who signed up: a place that came free,
// and the recording afterwards.
//
//   followed:<event>   set of emails that have been told of the recording
import { appBaseUrl, ctxForEmail, db, k, mailEnabled, sendMail, sendPush, siteName, visibleVideo, watchHref } from '../portal';
import { languageOf } from './languageStore';
import { isFor, phaseOf } from './live';
import { listEvents } from './liveStore';
import { attendedOf, signupsFor } from './signups';
import { translator } from './translate';
import { esc, inBatches } from './util';

const TWO_WEEKS = 14 * 24 * 3600 * 1000;

// One message about an event, in the person's own language, to their devices and
// by email. -> whether it went out
export async function tellAbout(email, event, { subject, line, path }) {
  const t = await translator(await languageOf(email));
  const title = `${t(subject)}: ${event.title}`;
  await sendPush([email], { title, body: t(line), url: path }).catch(() => {});
  if (!mailEnabled() || !appBaseUrl()) return true;
  const url = `${appBaseUrl()}${path}`;
  const site = (await siteName()) || 'the video portal';
  return sendMail({
    to: email,
    subject: title,
    text: `${event.title}\n\n${t(line)}\n${url}`,
    html: `<h1 style="font-size:20px">${esc(event.title)}</h1><p>${esc(t(line))}</p><p><a href="${esc(url)}">${esc(site)}</a></p>`,
  });
}

// To people who were waiting and now have a place. Best-effort.
export async function tellPromoted(event, emails) {
  await inBatches(emails, 4, async (email) => {
    const ctx = await ctxForEmail(email);
    if (ctx && isFor(event, ctx)) await tellAbout(email, event, { subject: 'You have a place', line: 'A place came free, and it is yours.', path: '/live' });
  });
}

// The recording, once there is one, to everyone who came or signed up.
export async function sendFollowUps({ now = Date.now(), budgetMs = 15000 } = {}) {
  const started = Date.now();
  let sent = 0;
  const events = (await listEvents()).filter(
    (e) => e.signup && e.recordingId && phaseOf(e, now) === 'over' && now - Date.parse(e.startsAt) < TWO_WEEKS
  );
  for (const event of events) {
    const key = k(`followed:${event.id}`);
    const [came, signed, told] = await Promise.all([attendedOf(event.id), signupsFor(event.id), db().smembers(key)]);
    const going = event.places ? signed.slice(0, event.places) : signed;
    const done = new Set((told || []).map(String));
    const left = [...new Set([...Object.keys(came), ...going])].filter((email) => !done.has(email));
    const results = await inBatches(left, 4, async (email) => {
      if (Date.now() - started > budgetMs) return false;
      const ctx = await ctxForEmail(email);
      if (!ctx || !(await visibleVideo(ctx, event.recordingId))) return false;
      // Claimed first, so running twice tells each person once.
      if (Number(await db().sadd(key, email)) !== 1) return false;
      await db().expire(key, 30 * 24 * 3600);
      const ok = await tellAbout(email, event, {
        subject: 'The recording is ready',
        line: 'Thank you for coming. You can watch it again, or catch what you missed.',
        path: watchHref(event.recordingId),
      });
      if (!ok) await db().srem(key, email);
      return ok;
    });
    sent += results.filter((r) => r.value).length;
  }
  return sent;
}
export const forgetFollowUps = (id) => db().del(k(`followed:${id}`));
