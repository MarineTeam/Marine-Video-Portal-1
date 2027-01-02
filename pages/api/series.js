// Series, as the caller may see them.
//
//   GET            -> { series: [...] } with how much of each is finished
//   GET ?id=...    -> { series } one, or 404
//   GET ?video=... -> { places: [...] } each series a video is in, with its
//                     neighbours, and whether it has a quiz: 'Up next'
//
// A series is a list of ids; only the ones this viewer may watch are returned,
// and a series with none of them does not exist as far as they can tell.
import { requireViewerCtx, visibleVideos } from '../../lib/portal';
import { allowMethods, attempt, text } from '../../lib/features/http';
import { getCourse, resultsOf } from '../../lib/features/courses';
import { placeIn, seriesFor } from '../../lib/features/series';
import { listSeries } from '../../lib/features/seriesStore';
import { isGuid } from '../../lib/features/util';
import { watchingOf } from '../../lib/features/watchedStore';
import { withMonitorApi } from '../../lib/monitor';

async function handler(req, res) {
  const ctx = await requireViewerCtx(req, res);
  if (!ctx) return;
  if (!allowMethods(req, res, ['GET'])) return;
  const id = text(req.query.id);
  const video = text(req.query.video);
  if (video && !isGuid(video)) return res.status(400).json({ error: 'Bad video id' });

  await attempt(res, 'Could not load the series', async () => {
    let list = await listSeries();
    if (id) list = list.filter((s) => s.id === id);
    if (video) list = list.filter((s) => s.videoIds.includes(video));
    // The common answer for a video page: no series, so no library read.
    if (!list.length) {
      if (id) return res.status(404).json({ error: 'Not found' });
      return res.json(video ? { places: [] } : { series: [] });
    }
    const [{ videos }, watching] = await Promise.all([visibleVideos(ctx), watchingOf(ctx.email)]);
    const byGuid = new Map(videos.map((v) => [v.guid, v]));
    const shown = list.map((s) => seriesFor(s, byGuid, watching.finished)).filter(Boolean);
    if (video) {
      const results = await resultsOf(ctx.email);
      const places = shown.map(async (s) => {
        const place = placeIn(s, video);
        const quiz = place && (await getCourse(s.id))?.quizzes[video];
        return place && { ...place, quiz: quiz ? (results[`${s.id}:${video}`]?.passed ? 'passed' : 'todo') : null };
      });
      return res.json({ places: (await Promise.all(places)).filter(Boolean) });
    }
    if (!id) return res.json({ series: shown });
    return shown[0] ? res.json({ series: shown[0] }) : res.status(404).json({ error: 'Not found' });
  });
}

export default withMonitorApi(handler);
