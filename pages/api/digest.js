// The caller's own weekly email.
//
//   GET          -> { available, on }
//   POST { on }  -> { on }
//
// `available` is false until an admin has set up email and scheduled jobs, so
// nobody is offered an email that would never arrive.
import { requireViewerCtx } from '../../lib/portal';
import { allowMethods, attempt } from '../../lib/features/http';
import { digestOn, digestSet } from '../../lib/features/digestStore';
import { digestProblem } from '../../lib/features/digestRun';
import { cronSecret } from '../../lib/cronAuth';
import { withMonitorApi } from '../../lib/monitor';

async function handler(req, res) {
  const ctx = await requireViewerCtx(req, res);
  if (!ctx) return;
  if (!allowMethods(req, res, ['GET', 'POST'])) return;
  await attempt(res, 'Could not save that', async () => {
    const available = Boolean(cronSecret()) && !digestProblem();
    if (req.method === 'GET') return res.json({ available, on: await digestOn(ctx.email) });
    const on = req.body?.on === true;
    if (on && !available) return res.status(409).json({ error: 'The weekly email is not set up yet' });
    await digestSet(ctx.email, on);
    return res.json({ on });
  });
}

export default withMonitorApi(handler);
