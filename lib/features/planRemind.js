// The morning's reading, to whoever asked for it. Run by the daily job.
//
//   plan_sent:<date>   set of emails, gone after two days
import { appBaseUrl, ctxForEmail, db, k, mailEnabled, sendMail, sendPush, siteName } from '../portal';
import { languageOf } from './languageStore';
import { listPlans, nextDay, planProgressOf, planReminders } from './plans';
import { translator } from './translate';
import { esc, inBatches } from './util';

export async function sendReadings({ now = Date.now(), budgetMs = 15000 } = {}) {
  const started = Date.now();
  const counts = { sent: 0, failed: 0, left: 0 };
  const wanted = Object.entries(await planReminders());
  if (!wanted.length) return counts;
  const [plans, name] = await Promise.all([listPlans(), siteName()]);
  const site = name || 'the video portal';
  const sentKey = k(`plan_sent:${new Date(now).toISOString().slice(0, 10)}`);
  const results = await inBatches(wanted, 4, async ([email, how]) => {
    if (Date.now() - started > budgetMs) return 'left';
    if (!(await ctxForEmail(email))) return null;
    const mine = await planProgressOf(email);
    const due = plans
      .filter((plan) => mine[plan.id])
      .map((plan) => ({ plan, day: nextDay(plan, mine[plan.id]) }))
      .filter(({ day }) => day !== null);
    if (!due.length) return null;
    // Claimed first, so the job running twice reminds once.
    if (Number(await db().sadd(sentKey, email)) !== 1) return null;
    await db().expire(sentKey, 2 * 24 * 3600);
    const t = await translator(await languageOf(email));
    const title = t("Today's reading");
    const lines = due.map(({ plan, day }) => ({ text: `${plan.title}: ${plan.days[day]}`, path: `/plans/${plan.id}` }));
    if (how !== 'email') {
      await sendPush([email], { title, body: lines.map((l) => l.text).join('\n'), url: lines.length > 1 ? '/plans' : lines[0].path });
      return 'sent';
    }
    if (!mailEnabled() || !appBaseUrl()) return null;
    const stop = t('You asked for this each morning. You can turn it off on the reading plans page.');
    const ok = await sendMail({
      to: email,
      subject: `${title} · ${site}`,
      text: `${lines.map((l) => `${l.text}\n${appBaseUrl()}${l.path}`).join('\n\n')}\n\n${stop}\n${appBaseUrl()}/plans`,
      html: `<h1 style="font-size:20px">${esc(title)}</h1><ul>${lines
        .map((l) => `<li><a href="${esc(appBaseUrl() + l.path)}">${esc(l.text)}</a></li>`)
        .join('')}</ul><p style="color:#666"><a href="${esc(`${appBaseUrl()}/plans`)}">${esc(stop)}</a></p>`,
    });
    if (ok) return 'sent';
    await db().srem(sentKey, email);
    throw new Error('not accepted');
  });
  for (const result of results) {
    if (result.error) counts.failed += 1;
    else if (result.value) counts[result.value] += 1;
  }
  return counts;
}
