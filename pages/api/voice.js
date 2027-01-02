// A video's spoken translations that staff have published.
//
//   GET ?video=... -> { voices: [{ lang, name, url }] }
//
// Each address is signed and stops working after four hours. 404 for a video
// the caller may not watch.
import { requireViewerCtx, transcriptLanguages, visibleVideo } from '../../lib/portal';
import { CAPTION_LANGUAGES } from '../../lib/features/captionWork';
import { allowMethods, attempt, text } from '../../lib/features/http';
import { publishedVoices } from '../../lib/features/mediaJobs';
import { withMonitorApi } from '../../lib/monitor';

async function handler(req, res) {
  const ctx = await requireViewerCtx(req, res);
  if (!ctx) return;
  if (!allowMethods(req, res, ['GET'])) return;
  res.setHeader('Cache-Control', 'private, no-store');
  await attempt(res, 'Could not load the spoken translations', async () => {
    const video = await visibleVideo(ctx, text(req.query.video));
    if (!video) return res.status(404).json({ error: 'Not found' });
    const voices = await publishedVoices(video.guid, (await transcriptLanguages(video.guid)).all);
    return res.json({ voices: voices.map((v) => ({ ...v, name: CAPTION_LANGUAGES[v.lang] || v.lang })) });
  });
}

export default withMonitorApi(handler);
