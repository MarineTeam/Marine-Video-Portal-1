// How far into a video its viewers get.
//
//   GET ?video=... -> { slices: [20 counts], length }
//
// Counts of viewers, with nobody named. Recorded from when this shipped; there
// is nothing to work it out from for earlier viewing.
import { anyVideo, requireStaffCtx } from '../../../lib/portal';
import { allowMethods, attempt, text } from '../../../lib/features/http';
import { retentionOf } from '../../../lib/features/watchedStore';
import { withMonitorApi } from '../../../lib/monitor';

async function handler(req, res) {
  const staff = await requireStaffCtx(req, res, 'analyticsRead');
  if (!staff) return;
  if (!allowMethods(req, res, ['GET'])) return;
  await attempt(res, 'Could not load the chart', async () => {
    const video = await anyVideo(text(req.query.video));
    if (!video || !staff.videoAllowed(video)) return res.status(404).json({ error: 'Not found' });
    return res.json({ slices: await retentionOf(video.guid), length: video.length });
  });
}

export default withMonitorApi(handler);
