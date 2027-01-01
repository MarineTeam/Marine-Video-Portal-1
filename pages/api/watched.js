// The parts of a video the caller has just played.
//
//   POST { video, slices: [0..19] } -> { ok }
//
// See lib/features/watched.js for what a slice is.
import { allowHourly, requireViewerCtx, visibleVideo } from '../../lib/portal';
import { allowMethods, attempt, text } from '../../lib/features/http';
import { cleanSlices } from '../../lib/features/watched';
import { recordPlayed } from '../../lib/features/watchedStore';
import { withMonitorApi } from '../../lib/monitor';

async function handler(req, res) {
  const ctx = await requireViewerCtx(req, res);
  if (!ctx) return;
  if (!allowMethods(req, res, ['POST'])) return;
  const slices = cleanSlices(req.body?.slices);
  if (!slices.length) return res.status(400).json({ error: 'Nothing to record' });
  if (!(await allowHourly('watched', ctx.email, 600))) return res.status(429).json({ error: 'Too many requests' });
  await attempt(res, 'Could not record that', async () => {
    const video = await visibleVideo(ctx, text(req.body?.video));
    if (!video) return res.status(404).json({ error: 'Not found' });
    await recordPlayed(ctx.email, video.guid, slices, { count: !ctx.staff });
    return res.json({ ok: true });
  });
}

export default withMonitorApi(handler);
