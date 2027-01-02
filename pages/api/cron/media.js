// For the workflow that speaks translations and cuts clips (scripts/make-media.mjs).
//
//   GET ?voices=1          -> { clips, voices }   voices only when it can speak
//   GET ?peek=1&voices=1   -> { waiting }         is there anything to do
//   POST { kind: 'clip' | 'voice', id, ok }       made, or could not be
//
// NOT a viewer or admin route, as api/cron/audio.js explains of itself.
import { allowMethods, attempt, text } from '../../../lib/features/http';
import { mediaMade, mediaReady, mediaWork } from '../../../lib/features/mediaJobs';
import { cronSecret, isCronAuthorized } from '../../../lib/cronAuth';
import { withMonitorApi } from '../../../lib/monitor';

async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  if (!mediaReady()) return res.status(404).json({ error: 'Not found' });
  if (!isCronAuthorized(req.headers?.authorization, cronSecret())) return res.status(401).json({ error: 'Unauthorized' });
  if (!allowMethods(req, res, ['GET', 'POST'])) return;
  await attempt(res, 'Could not update the clips and voices', async () => {
    if (req.method === 'GET') return res.json(await mediaWork({ voices: req.query.voices === '1', peek: req.query.peek === '1' }));
    const done = await mediaMade(text(req.body?.kind), text(req.body?.id), req.body?.ok === true);
    return done ? res.json({ ok: true }) : res.status(409).json({ error: 'That was not waiting, or its file is not in storage' });
  });
}

export default withMonitorApi(handler);
