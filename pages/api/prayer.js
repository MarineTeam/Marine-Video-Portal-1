// The prayer wall (lib/features/prayers.js).
//
//   GET -> { on, groups, moderator, prayers }
//   POST { text, group?, anon }   ask        POST { id, prayed }   I prayed, or not
//   POST { id, answer }           one's own  POST { id, report }   POST { id, keep }  moderators
//   DELETE ?id=...                one's own, or any for a moderator
//
// A request for a group the caller is not in does not exist to them. Nobody's
// address is in an answer, nor who asked without their name.
import { allowHourly, listGroups, requireViewerCtx, sessionDisplayName } from '../../lib/portal';
import { allowMethods, attempt, text } from '../../lib/features/http';
import {
  addPrayer,
  answerPrayer,
  canSee,
  deletePrayer,
  getPrayer,
  keepPrayer,
  listPrayers,
  moderates,
  prayedFor,
  prayerOn,
  reportPrayer,
  setPrayed,
} from '../../lib/features/prayers';
import { withMonitorApi } from '../../lib/monitor';

const SHOWN = 100;

async function handler(req, res) {
  const ctx = await requireViewerCtx(req, res);
  if (!ctx) return;
  if (!allowMethods(req, res, ['GET', 'POST', 'DELETE'])) return;
  await attempt(res, 'Could not load the prayer wall', async () => {
    if (!(await prayerOn())) return req.method === 'GET' ? res.json({ on: false }) : res.status(404).json({ error: 'Not found' });
    const who = { ...ctx, moderates: await moderates(ctx) };
    const groups = await listGroups();
    const mine = groups.filter((g) => ctx.groupIds.map(String).includes(g.id)).map((g) => ({ id: g.id, name: g.name }));
    const names = new Map(groups.map((g) => [g.id, g.name]));

    if (req.method === 'GET') {
      const list = (await listPrayers()).filter((p) => canSee(p, who)).slice(0, SHOWN);
      const prayed = await prayedFor(list.map((p) => p.id), ctx.email);
      return res.json({
        on: true,
        groups: mine,
        moderator: who.moderates,
        prayers: list.map((p, i) => ({
          id: p.id,
          name: p.anon ? '' : p.name,
          group: p.groupId ? names.get(p.groupId) || '' : '',
          text: p.text,
          at: p.at,
          answer: p.answer || '',
          answeredAt: p.answeredAt || null,
          mine: p.email === ctx.email,
          count: prayed[i].count,
          prayed: prayed[i].mine,
          ...(who.moderates ? { reported: p.reported === true } : {}),
        })),
      });
    }

    const id = text(req.method === 'DELETE' ? req.query.id : req.body?.id);
    if (!id && req.method === 'POST') {
      const groupId = text(req.body?.group) || null;
      if (groupId && !mine.some((g) => g.id === groupId)) return res.status(400).json({ error: 'That is not one of your groups' });
      if (!(await allowHourly('prayer', ctx.email, 10))) {
        return res.status(429).json({ error: 'That is a lot at once. Wait a little and go again.' });
      }
      const name = await sessionDisplayName(req, res, ctx.email);
      const made = await addPrayer({ email: ctx.email, name, anon: req.body?.anon === true, groupId, text: req.body?.text });
      return made ? res.json({ ok: true }) : res.status(400).json({ error: 'Write something first' });
    }

    const prayer = await getPrayer(id);
    if (!prayer || !canSee(prayer, who)) return res.status(404).json({ error: 'Not found' });
    const own = prayer.email === ctx.email;
    if (req.method === 'DELETE') {
      if (!own && !who.moderates) return res.status(403).json({ error: 'Only the person who asked can delete it' });
      await deletePrayer(prayer.id);
    } else if (typeof req.body.prayed === 'boolean') {
      await setPrayed(prayer.id, ctx.email, req.body.prayed);
    } else if (typeof req.body.answer === 'string') {
      if (!own) return res.status(403).json({ error: 'Only the person who asked can say how it was answered' });
      await answerPrayer(prayer, req.body.answer);
    } else if (req.body.report === true) {
      if (!(await allowHourly('prayerreport', ctx.email, 20))) return res.status(429).json({ error: 'Wait a little and go again.' });
      await reportPrayer(prayer, ctx.email);
    } else if (req.body.keep === true && who.moderates) {
      await keepPrayer(prayer);
    } else return res.status(400).json({ error: 'Nothing to do' });
    return res.json({ ok: true });
  });
}

export default withMonitorApi(handler);
