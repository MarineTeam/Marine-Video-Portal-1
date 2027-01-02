// Getting the library ready to be searched by meaning.
//
//   GET -> { on, total, waiting }
//   POST { } -> { done, waiting, failed }   the next few; called until none wait
//   POST { again: true }                    forgets all of it, to start over
import { allVideos, audit, requireStaffCtx } from '../../../lib/portal';
import { allowMethods, attempt } from '../../../lib/features/http';
import { forgetAllMeaning, indexMore, meaningOn, meaningState } from '../../../lib/features/meaning';
import { withMonitorApi } from '../../../lib/monitor';

export const config = { maxDuration: 60 };

async function handler(req, res) {
  const staff = await requireStaffCtx(req, res, 'videosManage', { unscoped: true });
  if (!staff) return;
  if (!allowMethods(req, res, ['GET', 'POST'])) return;
  await attempt(res, 'Could not prepare the library', async () => {
    if (req.method === 'GET') {
      const { total, waiting } = await meaningState(await allVideos());
      return res.json({ on: meaningOn(), total, waiting: waiting.length });
    }
    if (!meaningOn()) return res.status(409).json({ error: 'Searching by meaning is not set up yet' });
    if (req.body?.again === true) {
      await forgetAllMeaning();
      await audit(staff.email, 'meaning.again', '');
      return res.json({ ok: true });
    }
    const result = await indexMore(await allVideos());
    return !result.done && result.failed ? res.status(502).json({ error: 'The service did not answer. Try again later.' }) : res.json(result);
  });
}

export default withMonitorApi(handler);
