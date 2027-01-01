// What the caller has been asked to watch.
//
//   GET -> { required: [{ id, title, note, due, videos, left }] }
import { requireViewerCtx, visibleVideos } from '../../lib/portal';
import { allowMethods, attempt } from '../../lib/features/http';
import { listAssignments, requiredFor } from '../../lib/features/assignments';
import { watchingOf } from '../../lib/features/watchedStore';
import { withMonitorApi } from '../../lib/monitor';

async function handler(req, res) {
  const ctx = await requireViewerCtx(req, res);
  if (!ctx) return;
  if (!allowMethods(req, res, ['GET'])) return;
  await attempt(res, 'Could not load required viewing', async () => {
    const mine = (await listAssignments()).filter((a) => a.groupIds.some((id) => ctx.groupIds.includes(id)));
    if (!mine.length) return res.json({ required: [] });
    const [{ videos }, watching] = await Promise.all([visibleVideos(ctx), watchingOf(ctx.email)]);
    const byGuid = new Map(videos.map((v) => [v.guid, v]));
    return res.json({ required: requiredFor(mine, ctx.groupIds, byGuid, watching) });
  });
}

export default withMonitorApi(handler);
