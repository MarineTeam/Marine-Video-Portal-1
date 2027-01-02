// Sends this week's email to everyone who asked for it.
//
// Safe to run again: each person is claimed before their email goes out, so a
// second run only reaches whoever the first did not. That is what the schedule
// relies on — it runs two days in a row, and the second finishes what did not
// fit in the first.
import {
  appBaseUrl,
  ctxForEmail,
  loadLibrary,
  mailEnabled,
  sendMail,
  siteName,
  visibleFrom,
  watchHref,
} from '../portal';
import { listAssignments, requiredFor } from './assignments';
import { digestContent, digestEmail } from './digest';
import {
  alreadySent,
  claimDigest,
  digestRecipients,
  releaseDigest,
  unsubscribeToken,
  weekOf,
} from './digestStore';
import { languageOf } from './languageStore';
import { translator } from './translate';
import { inBatches } from './util';
import { watchingOf } from './watchedStore';

const AT_ONCE = 4;

// Why it cannot be sent, or '' when it can. Shown to nobody but staff and logs.
export function digestProblem() {
  if (!mailEnabled()) return 'email is not set up';
  if (!appBaseUrl()) return 'the portal address is not set';
  if (!unsubscribeToken('a@b.c')) return 'AUTH0_SECRET is not set';
  return '';
}

export async function sendDigests({ now = Date.now(), budgetMs = 45000 } = {}) {
  const started = Date.now();
  const week = weekOf(now);
  const [recipients, done] = await Promise.all([digestRecipients(), alreadySent(week)]);
  const waiting = recipients.filter((email) => !done.has(email));
  const counts = { sent: 0, nothingNew: 0, failed: 0, left: 0 };
  if (!waiting.length) return counts;

  const [library, assignments, name] = await Promise.all([loadLibrary(), listAssignments(), siteName()]);
  const site = name || 'the video portal';
  const baseUrl = appBaseUrl();

  const results = await inBatches(waiting, AT_ONCE, async (email) => {
    if (Date.now() - started > budgetMs) return 'left';
    // Access is decided now, not when they opted in. No access is skipped, not
    // forgotten: an unreadable viewer list looks the same from here, and
    // removing someone already deletes their choice (cleanup.js).
    const ctx = await ctxForEmail(email);
    if (!ctx) return 'nothingNew';
    if (!(await claimDigest(week, email))) return 'nothingNew';
    try {
      const [videos, watching] = await Promise.all([visibleFrom(library, ctx), watchingOf(email)]);
      const byGuid = new Map(videos.map((v) => [v.guid, v]));
      const required = requiredFor(assignments, ctx.groupIds, byGuid, watching);
      const content = digestContent({ videos, watching, required, now });
      if (!content) return 'nothingNew';
      const language = (await languageOf(email)) || 'en';
      const token = encodeURIComponent(unsubscribeToken(email));
      const message = digestEmail({
        content,
        site,
        baseUrl,
        watchHref,
        t: await translator(language),
        language,
        unsubscribeUrl: `${baseUrl}/unsubscribe?token=${token}`,
      });
      const ok = await sendMail({
        to: email,
        ...message,
        headers: {
          'List-Unsubscribe': `<${baseUrl}/api/unsubscribe?token=${token}>`,
          'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click',
        },
      });
      if (!ok) throw new Error('not accepted');
      return 'sent';
    } catch (err) {
      await releaseDigest(week, email).catch(() => {});
      throw err;
    }
  });
  for (const result of results) counts[result.error ? 'failed' : result.value] += 1;
  return counts;
}
