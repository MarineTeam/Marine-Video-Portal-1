// When in each video a search phrase is said.
//
//   GET ?q=...&ids=a,b,c -> { moments: { a: { at, text, lang? } } }
//
// The page already has its results; this asks where to open them. Ids are
// narrowed to the videos this viewer may watch before any transcript is read,
// and one that is not comes back exactly like one that never says it.
import { allowHourly, requireViewerCtx, visibleVideos } from '../../lib/portal';
import { allowMethods, attempt, text } from '../../lib/features/http';
import { MIN_QUERY, parseIds } from '../../lib/features/moments';
import { momentsIn } from '../../lib/features/transcriptRead';
import { withMonitorApi } from '../../lib/monitor';

async function handler(req, res) {
  const ctx = await requireViewerCtx(req, res);
  if (!ctx) return;
  if (!allowMethods(req, res, ['GET'])) return;
  const query = text(req.query.q).slice(0, 200);
  const ids = parseIds(req.query.ids);
  if (query.length < MIN_QUERY || !ids.length) return res.json({ moments: {} });
  if (!(await allowHourly('moments', ctx.email, 1200))) {
    return res.status(429).json({ error: 'Too many searches — try again shortly' });
  }
  await attempt(res, 'Could not search the transcripts', async () => {
    const { videos } = await visibleVideos(ctx);
    const allowed = new Set(videos.map((v) => v.guid));
    return res.json({ moments: await momentsIn(ids.filter((id) => allowed.has(id)), query) });
  });
}

export default withMonitorApi(handler);
