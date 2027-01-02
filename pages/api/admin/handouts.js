// Attaching files, links and questions to a video or a series.
//
//   GET ?video=... or ?series=...                   -> { handouts, storage }
//   POST { video | series, kind, title, ... }       -> { handout }
//   DELETE ?video=... or ?series=...&id=...         -> { ok }
//
// A file is added in two steps: this makes its record, then each part is sent
// to api/admin/handout-part. Viewers see it once every part has arrived. Staff
// limited to a group may do this for their own videos, and not for a series.
import { audit, requireStaffCtx } from '../../../lib/portal';
import { allowMethods, attempt, text } from '../../../lib/features/http';
import { addHandout, cleanHandout, deleteHandout, handoutsOn, isReady } from '../../../lib/features/handouts';
import { staffTarget } from '../../../lib/features/handoutStaff';
import { storageOn } from '../../../lib/features/storage';
import { withMonitorApi } from '../../../lib/monitor';

async function handler(req, res) {
  const staff = await requireStaffCtx(req, res, 'videosManage');
  if (!staff) return;
  if (!allowMethods(req, res, ['GET', 'POST', 'DELETE'])) return;
  await attempt(res, 'Could not update the handouts', async () => {
    const body = req.method === 'POST' ? req.body || {} : req.query;
    const target = await staffTarget(staff, body);
    if (!target) return res.status(404).json({ error: 'Not found' });
    if (req.method === 'GET') {
      const handouts = (await handoutsOn(target)).map((h) => ({ ...h, ready: isReady(h) }));
      return res.json({ handouts, storage: storageOn() });
    }
    if (req.method === 'DELETE') {
      const gone = await deleteHandout(target, text(req.query.id));
      if (!gone) return res.status(404).json({ error: 'Not found' });
      await audit(staff.email, 'handout.delete', gone.title);
      return res.json({ ok: true });
    }
    const cleaned = cleanHandout(body);
    if (!cleaned.ok) return res.status(400).json({ error: cleaned.error });
    const added = await addHandout(target, cleaned.handout);
    if (!added.ok) return res.status(409).json({ error: added.error });
    await audit(staff.email, 'handout.create', added.handout.title);
    return res.json({ handout: added.handout });
  });
}

export default withMonitorApi(handler);
