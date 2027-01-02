// Bible reading plans, and where the caller has got to.
//
//   GET                     -> { plans: [{ id, title, description, length, joined, done }], remind, reminders }
//   GET ?id=...             -> { plan: { ..., days, done, next, behind } }
//   GET ?id=...&day=...     -> { videos }   recordings on that day's passages
//   POST { id, join }       -> { ok }
//   POST { id, day, done }  -> { done }
//   POST { remind: 'push' | 'email' | 'off' } -> { remind }
import { mailEnabled, requireViewerCtx, visibleVideos } from '../../lib/portal';
import { allowMethods, attempt, text } from '../../lib/features/http';
import {
  daysBehind,
  getPlan,
  joinPlan,
  leavePlan,
  listPlans,
  markDay,
  nextDay,
  planProgressOf,
  planReminderOf,
  setPlanReminder,
  videosOn,
} from '../../lib/features/plans';
import { cronSecret } from '../../lib/cronAuth';
import { withMonitorApi } from '../../lib/monitor';

const MAX_VIDEOS = 8;

async function handler(req, res) {
  const ctx = await requireViewerCtx(req, res);
  if (!ctx) return;
  if (!allowMethods(req, res, ['GET', 'POST'])) return;
  await attempt(res, 'Could not load the reading plans', async () => {
    const source = req.method === 'POST' ? req.body || {} : req.query;
    if (req.method === 'POST' && source.remind !== undefined) {
      await setPlanReminder(ctx.email, text(source.remind));
      return res.json({ remind: await planReminderOf(ctx.email) });
    }
    const mine = await planProgressOf(ctx.email);
    if (!source.id) {
      if (req.method === 'POST') return res.status(400).json({ error: 'Which plan?' });
      const plans = await listPlans();
      return res.json({
        plans: plans.map((p) => ({
          id: p.id,
          title: p.title,
          description: p.description,
          length: p.days.length,
          joined: Boolean(mine[p.id]),
          done: (mine[p.id]?.done || []).filter((d) => d < p.days.length).length,
        })),
        // Reminders go out from the daily job, so are offered only with one.
        reminders: !cronSecret() ? [] : mailEnabled() ? ['push', 'email'] : ['push'],
        remind: await planReminderOf(ctx.email),
      });
    }
    const plan = await getPlan(text(source.id));
    if (!plan) return res.status(404).json({ error: 'Not found' });
    if (req.method === 'GET') {
      if (req.query.day !== undefined) {
        const day = plan.days[Number(text(req.query.day))];
        if (!day) return res.status(404).json({ error: 'Not found' });
        const { videos } = await visibleVideos(ctx);
        return res.json({ videos: (await videosOn(videos, day)).slice(0, MAX_VIDEOS).map(({ guid, title, length }) => ({ guid, title, length })) });
      }
      const at = mine[plan.id];
      return res.json({
        plan: {
          ...plan,
          joined: Boolean(at),
          done: at?.done || [],
          next: at ? nextDay(plan, at) : null,
          behind: at ? daysBehind(plan, at) : 0,
        },
      });
    }
    if (typeof source.join === 'boolean') {
      await (source.join ? joinPlan(ctx.email, plan.id) : leavePlan(ctx.email, plan.id));
      return res.json({ ok: true });
    }
    const done = await markDay(ctx.email, plan, source.day, source.done === true);
    return done ? res.json({ done }) : res.status(400).json({ error: 'Start the plan first' });
  });
}

export default withMonitorApi(handler);
