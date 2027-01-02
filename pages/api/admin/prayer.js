// Opening and closing the prayer wall. The requests themselves are on its page,
// where moderators see all of them.
//
//   GET -> { on, count, reported }     POST { on } -> { ok }
import { audit, requireStaffCtx } from '../../../lib/portal';
import { allowMethods, attempt } from '../../../lib/features/http';
import { listPrayers, prayerOn } from '../../../lib/features/prayers';
import { saveSettings } from '../../../lib/features/settings';
import { withMonitorApi } from '../../../lib/monitor';

async function handler(req, res) {
  const staff = await requireStaffCtx(req, res, 'commentsManage', { unscoped: true });
  if (!staff) return;
  if (!allowMethods(req, res, ['GET', 'POST'])) return;
  await attempt(res, 'Could not change the prayer wall', async () => {
    if (req.method === 'GET') {
      const [on, all] = await Promise.all([prayerOn(), listPrayers()]);
      return res.json({ on, count: all.length, reported: all.filter((p) => p.reported).length });
    }
    if (typeof req.body?.on !== 'boolean') return res.status(400).json({ error: 'On or off?' });
    await saveSettings('prayer', { on: req.body.on });
    await audit(staff.email, 'prayer.setting', req.body.on ? 'on' : 'off');
    return res.json({ ok: true });
  });
}

export default withMonitorApi(handler);
