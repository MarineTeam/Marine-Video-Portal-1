// Live events the caller is invited to.
//
//   GET              -> { events, past }
//   GET ?ics=<id>    -> a calendar file
//   POST { id, remind } -> { remind }   tell me in the morning, or do not
//
// An event's `embedUrl` is null until shortly before the start
// (lib/features/live.js). `past` holds the ones whose recording the caller may
// watch.
import { appBaseUrl, requireViewerCtx, siteName, visibleVideo } from '../../lib/portal';
import { allowMethods, attempt, text } from '../../lib/features/http';
import { eventView, isFor, phaseOf } from '../../lib/features/live';
import { calendarFile, hasReminder, setReminder } from '../../lib/features/liveExtras';
import { listEvents } from '../../lib/features/liveStore';
import { cronSecret } from '../../lib/cronAuth';
import { withMonitorApi } from '../../lib/monitor';

const MAX_PAST = 10;

async function handler(req, res) {
  const ctx = await requireViewerCtx(req, res);
  if (!ctx) return;
  if (!allowMethods(req, res, ['GET', 'POST'])) return;
  await attempt(res, 'Could not load live events', async () => {
    const mine = (await listEvents()).filter((event) => isFor(event, ctx));
    const wanted = text(req.method === 'POST' ? req.body?.id : req.query.ics);
    if (req.method === 'POST' || wanted) {
      const event = mine.find((e) => e.id === wanted && phaseOf(e) !== 'over');
      if (!event) return res.status(404).json({ error: 'Not found' });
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

    // Reminders go out from the daily job, so are offered only with one.
    const reminders = Boolean(cronSecret());
    const events = await Promise.all(
      mine
        .filter((event) => phaseOf(event) !== 'over')
        .map(async (event) => ({
          ...eventView(event),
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
