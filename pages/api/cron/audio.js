// For the workflow that turns videos into audio (scripts/make-audio.mjs).
//
//   GET           -> { jobs: [{ guid, source, path }], waiting }
//   POST { guid } -> { ok } once the file is in storage
//
// NOT a viewer or admin route: its caller proves itself with CRON_SECRET, as
// the other jobs do, and `source` is a signed address of a whole video. It is a
// 404 until that secret and somewhere to serve audio from are both set.
import { loadLibrary } from '../../../lib/portal';
import { allowMethods, attempt, text } from '../../../lib/features/http';
import { audioJobs, audioServed, registerAudio } from '../../../lib/features/listening';
import { isGuid } from '../../../lib/features/util';
import { cronSecret, isCronAuthorized } from '../../../lib/cronAuth';
import { withMonitorApi } from '../../../lib/monitor';

// More than one run gets through, so that a few that cannot be converted do not
// hold up the rest.
const PER_RUN = 20;

async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  const secret = cronSecret();
  if (!secret || !audioServed()) return res.status(404).json({ error: 'Not found' });
  if (!isCronAuthorized(req.headers?.authorization, secret)) return res.status(401).json({ error: 'Unauthorized' });
  if (!allowMethods(req, res, ['GET', 'POST'])) return;
  await attempt(res, 'Could not update the audio files', async () => {
    if (req.method === 'GET') return res.json(await audioJobs((await loadLibrary()).videos, PER_RUN));
    const guid = text(req.body?.guid);
    if (!isGuid(guid)) return res.status(400).json({ error: 'Bad video id' });
    return (await registerAudio(guid)) ? res.json({ ok: true }) : res.status(409).json({ error: 'There is no such file in storage' });
  });
}

export default withMonitorApi(handler);
