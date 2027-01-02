// The weekly email: what is new, what is due, and what was left unfinished.
// Everything in it is worked out per person by the same access rules as the
// homepage, so nobody is told about a video they cannot watch.
import { clock } from './util';

const WEEK_MS = 7 * 24 * 3600 * 1000;
const MAX_NEW = 10;
const MAX_UNFINISHED = 5;

// -> { fresh, due, unfinished }, or null when there is nothing worth sending.
export function digestContent({ videos, watching, required, now = Date.now() }) {
  const since = now - WEEK_MS;
  const fresh = videos
    .filter((v) => {
      const at = v.publishedAt ? Date.parse(v.publishedAt) : NaN;
      return at > since && at <= now && !watching.finished(v.guid);
    })
    .sort((a, b) => Date.parse(b.publishedAt) - Date.parse(a.publishedAt));
  const due = required.filter((item) => item.left > 0);
  const unfinished = videos
    .map((v) => ({ ...v, progress: watching.progress[v.guid] }))
    .filter((v) => v.progress?.seconds > 30 && !watching.finished(v.guid))
    .sort((a, b) => Date.parse(b.progress.updatedAt || 0) - Date.parse(a.progress.updatedAt || 0));
  if (!fresh.length && !due.length && !unfinished.length) return null;
  return {
    fresh: fresh.slice(0, MAX_NEW),
    moreFresh: Math.max(0, fresh.length - MAX_NEW),
    due,
    unfinished: unfinished.slice(0, MAX_UNFINISHED),
  };
}

const esc = (value) =>
  String(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');

// '2027-01-08' -> '8 January 2027'. A date, so the same in every time zone.
const longDate = (date, language) =>
  new Date(`${date}T00:00:00Z`).toLocaleDateString(language === 'en' ? 'en-GB' : language, {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC',
  });

// Titles are typed by people: escaped in the HTML, plain in the text.
export function digestEmail({ content, site, baseUrl, watchHref, unsubscribeUrl, t = (text) => text, language = 'en' }) {
  const link = (guid, t) => `${baseUrl}${watchHref(guid)}${t ? `?t=${Math.floor(t)}` : ''}`;
  const sections = [];
  if (content.fresh.length) {
    sections.push({
      heading: t('New this week'),
      items: content.fresh.map((v) => ({ text: v.title, url: link(v.guid), extra: v.length ? clock(v.length) : '' })),
      after: content.moreFresh ? t(`and ${content.moreFresh} more in the library`) : '',
    });
  }
  for (const item of content.due) {
    sections.push({
      heading: `${item.title}${item.due ? ` — ${t('due')} ${longDate(item.due, language)}` : ''}`,
      items: item.videos.filter((v) => !v.finished).map((v) => ({ text: v.title, url: link(v.guid), extra: '' })),
      after: '',
    });
  }
  if (content.unfinished.length) {
    sections.push({
      heading: t('Pick up where you left off'),
      items: content.unfinished.map((v) => ({
        text: v.title,
        url: link(v.guid),
        extra: t(`at ${clock(v.progress.seconds)}`),
      })),
      after: '',
    });
  }

  const foot = t('You asked for this weekly email.');
  const html = [
    '<div style="font-family:system-ui,sans-serif;max-width:560px">',
    `<h1 style="font-size:20px">${esc(site)}</h1>`,
    ...sections.map((s) =>
      [
        `<h2 style="font-size:16px;margin:24px 0 8px">${esc(s.heading)}</h2>`,
        '<ul style="padding-left:18px;margin:0">',
        ...s.items.map(
          (i) =>
            `<li style="margin:4px 0"><a href="${esc(i.url)}">${esc(i.text)}</a>${i.extra ? ` <span style="color:#666">${esc(i.extra)}</span>` : ''}</li>`
        ),
        '</ul>',
        s.after ? `<p style="color:#666;margin:4px 0">${esc(s.after)}</p>` : '',
      ].join('')
    ),
    `<p style="color:#666;font-size:12px;margin-top:32px">${esc(foot)} <a href="${esc(unsubscribeUrl)}">${esc(t('Stop these emails'))}</a></p>`,
    '</div>',
  ].join('\n');
  const text = [
    ...sections.map((s) =>
      [s.heading, ...s.items.map((i) => `- ${i.text}${i.extra ? ` (${i.extra})` : ''}\n  ${i.url}`), s.after]
        .filter(Boolean)
        .join('\n')
    ),
    `${foot}\n${t('Stop these emails')}: ${unsubscribeUrl}`,
  ].join('\n\n');
  return { subject: `${t('This week')}: ${site}`, html, text };
}
