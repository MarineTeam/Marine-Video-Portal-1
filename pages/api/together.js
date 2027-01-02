// A group watching at the same time (lib/features/together.js).
//
//   GET ?group=...                   -> { room }   null when nobody is
//   POST { group, video }            -> { room }   start, leading
//   POST { group, playing, seconds } -> { ok }     the leader's player, every few seconds
//   POST { group, take: true }       -> { room }   lead, if the leader is gone or you lead the group
//   DELETE ?group=...                -> { ok }     end it: whoever leads, or a leader of the group
//
// For members of a group with a page, and each needs to be able to watch the
// video themselves: someone who cannot is told only that the group is watching.
import { requireViewerCtx, sessionDisplayName, visibleVideo } from '../../lib/portal';
import { allowMethods, attempt, text } from '../../lib/features/http';
import { spaceFor } from '../../lib/features/groupSpaces';
import { arrive, closeRoom, isStale, lead, openRoom, placeIn, roomOf } from '../../lib/features/together';
import { withMonitorApi } from '../../lib/monitor';

async function handler(req, res) {
  const ctx = await requireViewerCtx(req, res);
  if (!ctx) return;
  if (!allowMethods(req, res, ['GET', 'POST', 'DELETE'])) return;
  await attempt(res, 'Could not watch together just now', async () => {
    const id = text(req.method === 'POST' ? req.body?.group : req.query.group);
    const space = await spaceFor(ctx, id);
    if (!space) return res.status(404).json({ error: 'Not found' });
    const room = await roomOf(id);
    const show = (r, more = {}) =>
      res.json({
        room: {
          video: r.video,
          hostName: r.hostName,
          leading: r.host === ctx.email,
          mayTake: r.host !== ctx.email && (isStale(r) || space.leader),
          playing: r.playing && !isStale(r),
          seconds: placeIn(r),
          ...more,
        },
      });

    if (req.method === 'GET') {
      if (!room) return res.json({ room: null });
      const video = await visibleVideo(ctx, room.video);
      if (!video) return res.json({ room: { hidden: true, hostName: room.hostName } });
      // Counted as here only from the watch page, which says so.
      const here = req.query.here === '1' ? await arrive(id, await sessionDisplayName(req, res, ctx.email)) : [];
      return show(room, { title: video.title, here });
    }
    if (req.method === 'DELETE') {
      if (room && room.host !== ctx.email && !space.leader) return res.status(403).json({ error: 'Only whoever leads can end it' });
      await closeRoom(id);
      return res.json({ ok: true });
    }

    const body = req.body;
    if (body.video !== undefined) {
      const video = await visibleVideo(ctx, text(body.video));
      if (!video) return res.status(404).json({ error: 'Not found' });
      // Someone else's evening is not replaced by accident.
      if (room && room.host !== ctx.email && !isStale(room) && !space.leader) {
        return res.status(409).json({ error: 'Your group is already watching something' });
      }
      const hostName = await sessionDisplayName(req, res, ctx.email);
      return show(await openRoom(id, { video: video.guid, host: ctx.email, hostName }), { title: video.title, here: [] });
    }
    if (!room) return res.status(404).json({ error: 'Not found' });
    if (body.take === true) {
      if (!isStale(room) && !space.leader) return res.status(409).json({ error: 'Someone is leading already' });
      if (!(await visibleVideo(ctx, room.video))) return res.status(404).json({ error: 'Not found' });
      const next = { ...room, host: ctx.email, hostName: await sessionDisplayName(req, res, ctx.email) };
      await lead(id, next, { playing: false, seconds: placeIn(room) });
      return show({ ...next, playing: false, seconds: placeIn(room) });
    }
    if (room.host !== ctx.email) return res.status(409).json({ error: 'Someone else is leading now' });
    await lead(id, room, { playing: body.playing, seconds: body.seconds });
    return res.json({ ok: true });
  });
}

export default withMonitorApi(handler);
