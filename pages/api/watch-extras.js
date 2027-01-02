// What goes with one video on its page, in one answer.
//
//   GET ?video=... -> { title, thumbnail, summary, speakers, topics, handouts, listen, downloads }
//
// 404 for a video the caller may not watch, like the page itself. A series'
// handouts are included for a video in it.
import { requireViewerCtx, visibleVideo } from '../../lib/portal';
import { allowMethods, attempt, text } from '../../lib/features/http';
import { readyHandouts } from '../../lib/features/handouts';
import { listeningSettings } from '../../lib/features/listening';
import { listSeries } from '../../lib/features/seriesStore';
import { summaryOf } from '../../lib/features/summaries';
import { tagsOn } from '../../lib/features/tags';
import { withMonitorApi } from '../../lib/monitor';

async function handler(req, res) {
  const ctx = await requireViewerCtx(req, res);
  if (!ctx) return;
  if (!allowMethods(req, res, ['GET'])) return;
  await attempt(res, 'Could not load what goes with this video', async () => {
    const video = await visibleVideo(ctx, text(req.query.video));
    if (!video) return res.status(404).json({ error: 'Not found' });
    const [summary, tags, series, settings] = await Promise.all([
      summaryOf(video.guid),
      tagsOn(video.guid),
      listSeries(),
      listeningSettings(),
    ]);
    const handouts = await readyHandouts([
      `v:${video.guid}`,
      ...series.filter((s) => s.videoIds.includes(video.guid)).map((s) => `s:${s.id}`),
    ]);
    return res.json({ title: video.title, thumbnail: video.thumbnail, summary, ...tags, handouts, ...settings });
  });
}

export default withMonitorApi(handler);
