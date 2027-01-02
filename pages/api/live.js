// Live events the caller is invited to.
//
//   GET              -> { events, past }
//   GET ?ics=<id>    -> a calendar file
//   POST { id, remind } -> { remind }   tell me in the morning, or do not
//   POST { id, going }  -> { signup }   sign up, or give the place back
//
// An event's `embedUrl` is null until shortly before the start
// (lib/features/live.js). `past` holds the ones whose recording the caller may
// watch.
import { appBaseUrl, requireViewerCtx, siteName, visibleVideo } from '../../lib/portal';
import { allowMethods, attempt, text } from '../../lib/features/http';
import { eventView, isFor, phaseOf } from '../../lib/features/live';
import { calendarFile, hasReminder, setReminder } from '../../lib/features/liveExtras';
import { tellPromoted } from '../../lib/features/liveFollow';
import { listEvents } from '../../lib/features/liveStore';
import { tendInPassing } from '../../lib/features/recordings';
import { signUp, signupsFor, standing, withdraw } from '../../lib/features/signups';
import { cronSecret } from '../../lib/cronAuth';
import { withMonitorApi } from '../../lib/monitor';

const MAX_PAST = 10;
export const config = { maxDuration: 60 };

// Where one person stands. Counts only: who else is coming is not said.
async function signupView(event, email) {
  if (!event.signup) return {};
  return { signup: { ...standing(event, await signupsFor(event.id), email), places: event.places } };
}

async function handler(req, res) {
  const ctx = await requireViewerCtx(req, res);
  if (!ctx) return;
  if (!allowMethods(req, res, ['GET', 'POST'])) return;
  await attempt(res, 'Could not load live events', async () => {
    const all = await listEvents();
    const mine = all.filter((event) => isFor(event, ctx));
    const wanted = text(req.method === 'POST' ? req.body?.id : req.query.ics);
    if (req.method === 'POST' || wanted) {
      const event = mine.find((e) => e.id === wanted && phaseOf(e) !== 'over');
      if (!event) return res.status(404).json({ error: 'Not found' });
      if (req.method === 'POST' && typeof req.body.going === 'boolean') {
        if (!event.signup) return res.status(404).json({ error: 'Not found' });
        if (req.body.going) {
          await signUp(event.id, ctx.email);
          if (cronSecret()) await setReminder(event.id, ctx.email, true, event.startsAt);
        } else {
          const promoted = await withdraw(event, ctx.email);
          await setReminder(event.id, ctx.email, false, event.startsAt);
          if (promoted) await tellPromoted(event, [promoted]);
        }
        return res.json(await signupView(event, ctx.email));
      }
      if (req.method === 'POST') {
        const remind = req.body.remind === true;
        await setReminder(event.id, ctx.email, remind, event.startsAt);
        return res.json({ remind });
      }
      res.setHeader('Content-Type', 'text/calendar; charset=utf-8');
      res.setHeader('Content-Disposition', 'attachment; filename="event.ics"');
      res.setHeader('Cache-Control', 'private, no-store');
      return res.send(calendarFile(event, { site: (await siteName()) || 'Video portal', url: `${appBaseUrl()}/live` }));
    }

    await tendInPassing({ events: all });

    // Reminders go out from the daily job, so are offered only with one.
    const reminders = Boolean(cronSecret());
    const events = await Promise.all(
      mine
        .filter((event) => phaseOf(event) !== 'over')
        .map(async (event) => ({
          ...eventView(event),
          ...(await signupView(event, ctx.email)),
          ...(reminders ? { remind: await hasReminder(event.id, ctx.email) } : {}),
        }))
    );
    const past = await Promise.all(
      mine
        .filter((event) => phaseOf(event) === 'over' && event.recordingId)
        .reverse()
        .slice(0, MAX_PAST)
        .map(async (event) => {
          const video = await visibleVideo(ctx, event.recordingId);
          return video && { id: event.id, title: event.title, startsAt: event.startsAt, recordingId: video.guid };
        })
    );
    return res.json({ events, past: past.filter(Boolean) });
  });
}

export default withMonitorApi(handler);
