// Where to listen to a video, or save it for offline.
//
//   GET ?video=...&for=listen            -> { url, type }
//   GET ?video=...&for=download          -> { url, type, title, kind }
//   GET ?video=...&for=check             -> { ok } may this person still have it
//
// Off until staff turn it on (lib/features/listening.js). The address is a
// signed one of bunny's that stops working: after four hours for listening, as
// the phone goes on asking for more while it plays, and one hour for saving.
import { allowHourly, requireViewerCtx, visibleVideo } from '../../lib/portal';
import { allowMethods, attempt, text } from '../../lib/features/http';
import { listeningSettings, mediaFor } from '../../lib/features/listening';
import { withMonitorApi } from '../../lib/monitor';

async function handler(req, res) {
  const ctx = await requireViewerCtx(req, res);
  if (!ctx) return;
  if (!allowMethods(req, res, ['GET'])) return;
  res.setHeader('Cache-Control', 'private, no-store');
  await attempt(res, 'Could not open that', async () => {
    const use = text(req.query.for);
    const settings = await listeningSettings();
    const allowed = use === 'listen' ? settings.listen : ['download', 'check'].includes(use) && settings.downloads !== 'off';
    const video = allowed ? await visibleVideo(ctx, text(req.query.video)) : null;
    if (!video) return res.status(404).json({ error: 'Not found' });
    if (use === 'check') return res.json({ ok: true });
    if (!(await allowHourly('media', ctx.email, 60))) {
      return res.status(429).json({ error: 'That is a lot at once. Try again later.' });
    }
    const kind = use === 'download' ? settings.downloads : 'audio';
    const media = await mediaFor(video.guid, kind, use === 'download' ? 3600 : 4 * 3600);
    if (!media) return res.status(404).json({ error: 'There is no file for this video' });
    return res.json({ url: media.url, type: media.type, ...(use === 'download' ? { title: video.title, kind } : {}) });
  });
}

export default withMonitorApi(handler);
