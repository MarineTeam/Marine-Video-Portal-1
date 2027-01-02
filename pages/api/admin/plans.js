// Writing reading plans.
//
//   GET -> { plans: [{ id, title, description, days: 'one line a day' }] }
//   POST { id?, title, description, days } -> { plan }
//   DELETE ?id=... -> { ok }
//
// Changing a plan keeps each reader's ticks by day number, so a day added in the
// middle moves the rest along: the form says so.
import { audit, requireStaffCtx } from '../../../lib/portal';
import { allowMethods, attempt, text } from '../../../lib/features/http';
import { cleanPlan, deletePlan, getPlan, listPlans, savePlan } from '../../../lib/features/plans';
import { withMonitorApi } from '../../../lib/monitor';

async function handler(req, res) {
  const staff = await requireStaffCtx(req, res, 'videosManage', { unscoped: true });
  if (!staff) return;
  if (!allowMethods(req, res, ['GET', 'POST', 'DELETE'])) return;
  await attempt(res, 'Could not update the reading plans', async () => {
    if (req.method === 'GET') {
      return res.json({ plans: (await listPlans()).map((p) => ({ ...p, length: p.days.length, days: p.days.join('\n') })) });
    }
    if (req.method === 'DELETE') {
      const plan = await getPlan(text(req.query.id));
      if (!plan) return res.status(404).json({ error: 'Not found' });
      await deletePlan(plan.id);
      await audit(staff.email, 'plan.delete', plan.title);
      return res.json({ ok: true });
    }
    const cleaned = cleanPlan(req.body);
    if (!cleaned.ok) return res.status(400).json({ error: cleaned.error });
    const id = text(req.body?.id);
    const saved = await savePlan(cleaned.plan, id || null);
    if (!saved.ok) return res.status(409).json({ error: saved.error });
    await audit(staff.email, id ? 'plan.update' : 'plan.create', saved.plan.title);
    return res.json({ plan: saved.plan });
  });
}

export default withMonitorApi(handler);
