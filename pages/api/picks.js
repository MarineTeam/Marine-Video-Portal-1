// Videos the caller might want next (lib/features/picks.js).
//
//   GET -> { picks: [{ guid, title, length, thumbnail, speakers, why: { kind, name } }] }
import { listGroups, requireViewerCtx, visibleVideos } from '../../lib/portal';
import { allowMethods, attempt } from '../../lib/features/http';
import { groupFavourites, pickFor } from '../../lib/features/picks';
import { listSeries } from '../../lib/features/seriesStore';
import { allTags } from '../../lib/features/tags';
import { watchingOf } from '../../lib/features/watchedStore';
import { withMonitorApi } from '../../lib/monitor';

const MAX_GROUPS = 3;

async function popularIn(groupIds) {
  if (!groupIds.length) return {};
  const mine = (await listGroups()).filter((g) => groupIds.map(String).includes(g.id)).slice(0, MAX_GROUPS);
  const counts = {};
  for (const popular of await Promise.all(mine.map((g) => groupFavourites(g, watchingOf)))) {
    for (const [guid, n] of Object.entries(popular)) counts[guid] = Math.max(counts[guid] || 0, n);
  }
  return counts;
}

async function handler(req, res) {
  const ctx = await requireViewerCtx(req, res);
  if (!ctx) return;
  if (!allowMethods(req, res, ['GET'])) return;
  await attempt(res, 'Could not load suggestions', async () => {
    const [{ videos }, tags, series, watching, popular] = await Promise.all([
      visibleVideos(ctx),
      allTags(),
      listSeries(),
      watchingOf(ctx.email),
      popularIn(ctx.groupIds),
    ]);
    const byGuid = new Map(videos.map((v) => [v.guid, v]));
    const picks = pickFor({ videos, tags, series, watching, popular });
    return res.json({
      picks: picks.map(({ guid, why }) => {
        const { title, length, thumbnail } = byGuid.get(guid);
        return { guid, title, length, thumbnail, speakers: tags[guid]?.speakers || [], why };
      }),
    });
  });
}

export default withMonitorApi(handler);
