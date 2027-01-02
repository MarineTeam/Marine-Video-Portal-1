// Searching by meaning (lib/features/meaning.js).
//
//   GET            -> { on }
//   POST { query } -> { results: [{ guid, title, thumbnail, length, at, text }] }
//
// Only when asked for, because the words searched for go to another service.
// Only videos the caller may watch are compared, and the search is not kept.
import { allowHourly, requireViewerCtx, visibleVideos } from '../../lib/portal';
import { allowMethods, attempt } from '../../lib/features/http';
import { closest, meaningOn } from '../../lib/features/meaning';
import { cleanLine } from '../../lib/features/util';
import { withMonitorApi } from '../../lib/monitor';

async function handler(req, res) {
  const ctx = await requireViewerCtx(req, res);
  if (!ctx) return;
  if (!allowMethods(req, res, ['GET', 'POST'])) return;
  await attempt(res, 'Could not search by meaning', async () => {
    if (req.method === 'GET') return res.json({ on: meaningOn() });
    if (!meaningOn()) return res.status(404).json({ error: 'Not found' });
    const query = cleanLine(req.body?.query, 300);
    if (query.length < 3) return res.status(400).json({ error: 'Type what you are looking for' });
    if (!(await allowHourly('meaning', ctx.email, 60))) return res.status(429).json({ error: 'That is a lot at once. Try again later.' });
    const videos = new Map((await visibleVideos(ctx)).videos.map((v) => [v.guid, v]));
    const found = await closest([...videos.keys()], query);
    return res.json({
      results: found.map(({ guid, at, text }) => {
        const { title, thumbnail, length } = videos.get(guid);
        return { guid, title, thumbnail, length, at, text: text.length > 180 ? `${text.slice(0, 179)}…` : text };
      }),
    });
  });
}

export default withMonitorApi(handler);
