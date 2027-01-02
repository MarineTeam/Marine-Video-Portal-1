// A video's sermon notes, and what the caller has filled in.
//
//   GET ?video=...           -> { title, outline: { lines, answers, extra } | null }
//   GET ?video=...&words=1   -> { words }   what belongs in the gaps, when asked for
//   POST { video, answers, extra } -> { ok }
//
// 404 for a video the caller may not watch.
import { allowHourly, requireViewerCtx, visibleVideo } from '../../lib/portal';
import { allowMethods, attempt, text } from '../../lib/features/http';
import { outlineFor, saveAnswers, wordsOf } from '../../lib/features/outlines';
import { withMonitorApi } from '../../lib/monitor';

async function handler(req, res) {
  const ctx = await requireViewerCtx(req, res);
  if (!ctx) return;
  if (!allowMethods(req, res, ['GET', 'POST'])) return;
  await attempt(res, 'Could not load the notes', async () => {
    const video = await visibleVideo(ctx, text(req.method === 'POST' ? req.body?.video : req.query.video));
    if (!video) return res.status(404).json({ error: 'Not found' });
    if (req.method === 'POST') {
      if (!(await allowHourly('outline', ctx.email, 600))) return res.status(429).json({ error: 'Wait a moment and try again' });
      const ok = await saveAnswers(ctx.email, video.guid, req.body?.answers, req.body?.extra);
      return ok ? res.json({ ok: true }) : res.status(404).json({ error: 'Those notes are no longer here' });
    }
    if (req.query.words === '1') return res.json({ words: await wordsOf(video.guid) });
    return res.json({ title: video.title, outline: await outlineFor(ctx.email, video.guid) });
  });
}

export default withMonitorApi(handler);
