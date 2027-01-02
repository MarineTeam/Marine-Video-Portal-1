// Scheduled job, every morning. Each part does nothing until it is set up, and
// one failing does not stop the next:
//
//   reminders      people who asked to be told about an event in the coming day
//   readings       the day's Bible reading, to whoever asked (planRemind.js)
//   serving        whoever is down to serve in the next few days (rota.js)
//   followup       remembers who is new, while there is a follow-up list
//   recordings     finished events into the library (recordings.js)
//   weekly email   on Fridays, and again on Saturdays for whoever Friday had no
//                  time for; each person is sent one a week (digestRun.js)
//   backup         any other day, when the last is a week old (backupStore.js)
//   meaning        new transcripts, for searching by meaning (meaning.js)
//
// NOT a viewer or admin route. Its caller is Vercel's cron runner, proven by
// CRON_SECRET, exactly as for api/cron/transcripts. Without that secret it is a
// 404. One job rather than three, because the host's free plan limits them.
import { allVideos } from '../../../lib/portal';
import { backupProblem, weeklyBackup } from '../../../lib/features/backupStore';
import { digestProblem, sendDigests } from '../../../lib/features/digestRun';
import { followUpOn, noticeViewers } from '../../../lib/features/followup';
import { sendReminders } from '../../../lib/features/liveRemind';
import { indexMore, meaningOn } from '../../../lib/features/meaning';
import { sendReadings } from '../../../lib/features/planRemind';
import { sendRotaReminders } from '../../../lib/features/rota';
import { tendRecordings } from '../../../lib/features/recordings';
import { cronSecret, isCronAuthorized } from '../../../lib/cronAuth';
import { withMonitorApi } from '../../../lib/monitor';

export const config = { maxDuration: 60 };

// The day in UTC, which is also what the schedule is in.
const isDigestDay = (now) => [5, 6].includes(new Date(now).getUTCDay());

async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  const secret = cronSecret();
  if (!secret) return res.status(404).json({ error: 'Not found' });
  if (req.method !== 'GET') {
    res.setHeader('Allow', 'GET');
    return res.status(405).json({ error: 'Method not allowed' });
  }
  if (!isCronAuthorized(req.headers?.authorization, secret)) return res.status(401).json({ error: 'Unauthorized' });

  // Counts only: this answer goes to a log.
  const out = { ok: true };
  const run = async (name, work) => {
    try {
      out[name] = await work();
    } catch (err) {
      console.error(`The daily job's ${name} failed:`, err);
      out.ok = false;
      out[name] = { error: 'failed' };
    }
  };
  await run('reminders', () => sendReminders({ budgetMs: 10000 }));
  await run('readings', () => sendReadings({ budgetMs: 10000 }));
  await run('serving', () => sendRotaReminders({ budgetMs: 8000 }));
  // Notes who is new, so that "new" does not depend on somebody looking.
  await run('followup', async () => ((await followUpOn()) ? { known: (await noticeViewers()).length } : { skipped: 'off' }));
  await run('recordings', async () => {
    const done = await tendRecordings();
    return done ? { ...done.imports, told: done.told } : { skipped: 'already being done' };
  });
  if (isDigestDay(Date.now())) {
    await run('digest', () => {
      const problem = digestProblem();
      return problem ? { skipped: problem } : sendDigests({ budgetMs: 20000 });
    });
  } else {
    await run('backup', () => {
      const problem = backupProblem();
      return problem ? { skipped: problem } : weeklyBackup();
    });
  }
  // Last: what it does not reach today is there tomorrow.
  await run('meaning', async () => (meaningOn() ? indexMore(await allVideos(), { budgetMs: 8000, most: 10 }) : { skipped: 'not set up' }));
  return res.status(out.ok ? 200 : 500).json(out);
}

export default withMonitorApi(handler);
