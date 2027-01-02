// Telling people about a live event: in the morning, those who asked; when a
// member of staff presses the button, everyone it is for.
import { appBaseUrl, ctxForEmail, listGroups, listViewers, mailEnabled, sendMail, sendPush, siteName } from '../portal';
import { isFor, phaseOf } from './live';
import { listEvents } from './liveStore';
import { claimReminder, releaseReminder, reminderEmails } from './liveExtras';
import { languageOf } from './languageStore';
import { translator } from './translate';
import { inBatches } from './util';

const esc = (value) => String(value).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const DAY = 24 * 3600 * 1000;

// Events in the coming day, to whoever asked and may still see them. Each
// person is claimed first, so running twice sends once.
export async function sendReminders({ now = Date.now(), budgetMs = 20000 } = {}) {
  const started = Date.now();
  const counts = { reminded: 0, failed: 0 };
  const soon = (await listEvents()).filter(
    (event) => phaseOf(event, now) !== 'over' && Date.parse(event.startsAt) - now < DAY
  );
  if (!soon.length) return counts;
  const site = (await siteName()) || 'the video portal';
  const url = `${appBaseUrl()}/live`;
  for (const event of soon) {
    const results = await inBatches(await reminderEmails(event.id), 4, async (email) => {
      if (Date.now() - started > budgetMs) return false;
      const ctx = await ctxForEmail(email);
      if (!ctx || !isFor(event, ctx) || !(await claimReminder(event.id, email))) return false;
      const t = await translator(await languageOf(email));
      const title = `${t('Live today')}: ${event.title}`;
      await sendPush([email], { title, body: site, url: '/live' }).catch(() => {});
      if (!mailEnabled() || !appBaseUrl()) return true;
      const line = t('You asked to be reminded. It plays in the portal:');
      const ok = await sendMail({
        to: email,
        subject: title,
        text: `${event.title}\n\n${line} ${url}\n\n${t('The player opens here 15 minutes before it starts.')}`,
        html: `<h1 style="font-size:20px">${esc(event.title)}</h1><p>${esc(line)} <a href="${esc(url)}">${esc(site)}</a></p><p style="color:#666">${esc(t('The player opens here 15 minutes before it starts.'))}</p>`,
      });
      if (!ok) await releaseReminder(event.id, email).catch(() => {});
      return ok;
    });
    for (const result of results) {
      if (result.error) counts.failed += 1;
      else if (result.value) counts.reminded += 1;
    }
  }
  return counts;
}

// A notification now, to the devices of everyone it is for.
export async function announceEvent(event) {
  const members = event.groupIds.length
    ? (await listGroups()).filter((g) => event.groupIds.includes(g.id)).flatMap((g) => g.members)
    : (await listViewers()).map((v) => v.email);
  await sendPush([...new Set(members)], {
    title: event.title,
    body: phaseOf(event) === 'on' ? 'Live now' : 'Live soon',
    url: '/live',
  });
}
