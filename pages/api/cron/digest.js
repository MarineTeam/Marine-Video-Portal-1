// Scheduled job: the weekly email (lib/features/digestRun.js).
//
// NOT a viewer or admin route. Its caller is Vercel's cron runner, proven by
// CRON_SECRET, exactly as for api/cron/transcripts. Without that secret it is a
// 404; without email set up it does nothing and says so.
//
// vercel.json runs it on Fridays and again on Saturdays. The second run only
// reaches people the first had no time for: each person is sent one a week.
import { digestProblem, sendDigests } from '../../../lib/features/digestRun';
import { cronSecret, isCronAuthorized } from '../../../lib/cronAuth';
import { withMonitorApi } from '../../../lib/monitor';

export const config = { maxDuration: 60 };

async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  const secret = cronSecret();
  if (!secret) return res.status(404).json({ error: 'Not found' });
  if (req.method !== 'GET') {
    res.setHeader('Allow', 'GET');
    return res.status(405).json({ error: 'Method not allowed' });
  }
  if (!isCronAuthorized(req.headers?.authorization, secret)) return res.status(401).json({ error: 'Unauthorized' });
  const problem = digestProblem();
  if (problem) return res.json({ ok: true, skipped: problem });
  try {
    // Counts only: this answer goes to a log.
    return res.json({ ok: true, ...(await sendDigests()) });
  } catch (err) {
    console.error('The weekly email failed:', err);
    return res.status(500).json({ error: 'The weekly email failed' });
  }
}

export default withMonitorApi(handler);
