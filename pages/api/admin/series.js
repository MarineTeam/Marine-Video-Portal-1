// Creating, changing and deleting series.
//
//   GET -> { series }   POST { id?, title, description, videoIds } -> { series }
//   DELETE ?id=... -> { ok }
//
// Needs the capability to manage videos, library-wide: a series is shown to
// everyone who can watch something in it. It grants no access to anything.
import { audit, requireStaffCtx } from '../../../lib/portal';
import { allowMethods, attempt, text } from '../../../lib/features/http';
import { deleteCourse } from '../../../lib/features/courses';
import { forgetHandouts } from '../../../lib/features/handouts';
import { cleanSeries } from '../../../lib/features/series';
import { deleteSeries, getSeries, listSeries, saveSeries } from '../../../lib/features/seriesStore';
import { withMonitorApi } from '../../../lib/monitor';

async function handler(req, res) {
  const staff = await requireStaffCtx(req, res, 'videosManage', { unscoped: true });
  if (!staff) return;
  if (!allowMethods(req, res, ['GET', 'POST', 'DELETE'])) return;
  await attempt(res, 'Could not update the series', async () => {
    if (req.method === 'GET') return res.json({ series: await listSeries() });
    if (req.method === 'DELETE') {
      const series = await getSeries(text(req.query.id));
      if (!series) return res.status(404).json({ error: 'Not found' });
      // Its handouts first: with the series gone nothing would lead to them.
      await forgetHandouts(`s:${series.id}`);
      await deleteCourse(series.id);
      await deleteSeries(series.id);
      await audit(staff.email, 'series.delete', series.title);
      return res.json({ ok: true });
    }
    const cleaned = cleanSeries(req.body);
    if (!cleaned.ok) return res.status(400).json({ error: cleaned.error });
    const id = text(req.body?.id);
    const saved = await saveSeries(cleaned.series, id || null);
    if (!saved.ok) return res.status(409).json({ error: saved.error });
    await audit(staff.email, id ? 'series.update' : 'series.create', `${saved.series.title} (${saved.series.videoIds.length} videos)`);
    return res.json({ series: saved.series });
  });
}

export default withMonitorApi(handler);
