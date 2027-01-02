// Handouts for a video or a series the caller may watch.
//
//   GET ?video=... or ?series=...   -> { handouts }
//   ... &id=...                     -> the file itself
//
// A file is asked for again each time and passes through here, so there is no
// address of it to hand on. Everything refused is a 404.
import { requireViewerCtx, visibleVideo, visibleVideos } from '../../lib/portal';
import { allowMethods, attempt, text } from '../../lib/features/http';
import { handoutsOn, isReady, partPath, readyHandouts, targetOf, typeOf } from '../../lib/features/handouts';
import { getSeries } from '../../lib/features/seriesStore';
import { getFile } from '../../lib/features/storage';
import { withMonitorApi } from '../../lib/monitor';

export const config = { maxDuration: 60, api: { responseLimit: false } };

async function mayOpen(ctx, { video, series }) {
  if (video) return Boolean(await visibleVideo(ctx, video));
  const found = await getSeries(series);
  if (!found) return false;
  const mine = new Set((await visibleVideos(ctx)).videos.map((v) => v.guid));
  return found.videoIds.some((guid) => mine.has(guid));
}

async function handler(req, res) {
  const ctx = await requireViewerCtx(req, res);
  if (!ctx) return;
  if (!allowMethods(req, res, ['GET'])) return;
  await attempt(res, 'Could not open that', async () => {
    const wanted = { video: text(req.query.video), series: text(req.query.series) };
    const target = targetOf(wanted);
    if (!target || !(await mayOpen(ctx, wanted))) return res.status(404).json({ error: 'Not found' });
    const id = text(req.query.id);
    if (!id) return res.json({ handouts: await readyHandouts([target]) });

    const item = (await handoutsOn(target)).find((h) => h.id === id && h.kind === 'file' && isReady(h));
    const first = item && (await getFile(partPath(item.id, 0)));
    if (!first) return res.status(404).json({ error: 'Not found' });
    const [type] = typeOf(item.name);
    // Only what a browser shows without running anything opens in place.
    const inline = /^(application\/pdf|image\/)/.test(type);
    res.setHeader('Content-Type', type);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cache-Control', 'private, no-store');
    res.setHeader(
      'Content-Disposition',
      `${inline ? 'inline' : 'attachment'}; filename*=UTF-8''${encodeURIComponent(item.name).replace(/['()*]/g, (c) => `%${c.charCodeAt(0).toString(16)}`)}`
    );
    // Sent as it arrives: the host refuses a whole answer over 4.5 MB.
    res.write(first);
    for (let part = 1; part < item.parts; part += 1) {
      const bytes = await getFile(partPath(item.id, part));
      // Too late for an error page: cut the connection, so that the browser
      // reports a failed download and not a complete one.
      if (!bytes) return res.destroy();
      res.write(bytes);
    }
    return res.end();
  });
}

export default withMonitorApi(handler);
