// Which of the optional pages have anything in them, for the homepage's links.
//
//   GET -> { browse, series, groups, live, plans, ask, downloads }
import { db, k, requireViewerCtx } from '../../lib/portal';
import { aiOn } from '../../lib/features/ai';
import { allowMethods, attempt } from '../../lib/features/http';
import { listSpaces } from '../../lib/features/groupSpaces';
import { listeningSettings } from '../../lib/features/listening';
import { tendInPassing } from '../../lib/features/recordings';
import { withMonitorApi } from '../../lib/monitor';

export const config = { maxDuration: 60 };

async function handler(req, res) {
  const ctx = await requireViewerCtx(req, res);
  if (!ctx) return;
  if (!allowMethods(req, res, ['GET'])) return;
  await attempt(res, 'Could not load the menu', async () => {
    const [tags, series, live, plans, imports, spaces, settings] = await Promise.all([
      db().hlen(k('video_tags')),
      db().hlen(k('series')),
      db().hlen(k('live')),
      db().hlen(k('plans')),
      db().hlen(k('imports')),
      listSpaces(),
      listeningSettings(),
    ]);
    await tendInPassing({ imports: Number(imports) });
    return res.json({
      library: true,
      browse: Number(tags) > 0,
      series: Number(series) > 0,
      live: Number(live) > 0,
      plans: Number(plans) > 0,
      groups: Object.entries(spaces).some(([id, s]) => ctx.groupIds.map(String).includes(id) || s.leaders.includes(ctx.email)),
      ask: aiOn(),
      downloads: settings.downloads !== 'off',
    });
  });
}

export default withMonitorApi(handler);
