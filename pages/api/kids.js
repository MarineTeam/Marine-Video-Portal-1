// What a child is shown, in a browser a parent has handed over.
//
//   GET                -> { name, colour, videos }
//   GET ?video=...     -> { title, embedUrl, at }
//   POST { video, seconds, duration }
//   POST { pin }       -> back to the parent
//
// Answers only in children's mode. A video is there when the parent may watch
// it as an ordinary viewer AND staff have marked it suitable.
import { embedUrl, requireKidCtx, visibleVideo, visibleVideos } from '../../lib/portal';
import { familyOf, isProfile, isSuitable, kidProgress, saveKidProgress, suitableVideos, tryPin } from '../../lib/features/family';
import { allowMethods, attempt, text } from '../../lib/features/http';
import { stopKid } from '../../lib/features/kidMode';
import { withMonitorApi } from '../../lib/monitor';

async function handler(req, res) {
  const ctx = await requireKidCtx(req, res);
  if (!ctx) return;
  if (!allowMethods(req, res, ['GET', 'POST'])) return;
  res.setHeader('Cache-Control', 'private, no-store');
  await attempt(res, 'Could not load the videos', async () => {
    if (req.method === 'POST' && req.body?.pin !== undefined) {
      const answer = await tryPin(ctx.email, text(req.body.pin));
      if (answer === 'wait') return res.status(429).json({ error: 'Too many tries. Wait a quarter of an hour.' });
      if (answer === 'wrong') return res.status(403).json({ error: 'That is not the number' });
      await stopKid(ctx.session);
      return res.json({ ok: true });
    }
    const child = isProfile(await familyOf(ctx.email), ctx.profile);
    if (!child) return res.status(404).json({ error: 'Not found' });
    const wanted = text(req.method === 'POST' ? req.body?.video : req.query.video);
    if (!wanted && req.method === 'GET') {
      const [{ videos }, suitable, progress] = await Promise.all([visibleVideos(ctx), suitableVideos(), kidProgress(ctx.email, child.id)]);
      return res.json({
        name: child.name,
        colour: child.colour,
        videos: videos
          .filter((v) => suitable.has(v.guid))
          .map(({ guid, title, thumbnail, length }) => ({ guid, title, thumbnail, length, at: progress[guid]?.at || 0, done: progress[guid]?.done === true })),
      });
    }
    const video = (await isSuitable(wanted)) ? await visibleVideo(ctx, wanted) : null;
    if (!video) return res.status(404).json({ error: 'Not found' });
    if (req.method === 'POST') {
      const [seconds, duration] = [Number(req.body.seconds), Number(req.body.duration)];
      if (!(seconds >= 0 && seconds < 1e6) || !(duration > 0 && duration < 1e6)) return res.status(400).json({ error: 'Bad time' });
      await saveKidProgress(ctx.email, child.id, video.guid, seconds, duration);
      return res.json({ ok: true });
    }
    const before = (await kidProgress(ctx.email, child.id))[video.guid];
    return res.json({ title: video.title, embedUrl: embedUrl(video.guid), at: before && !before.done ? before.at : 0 });
  });
}

export default withMonitorApi(handler);
