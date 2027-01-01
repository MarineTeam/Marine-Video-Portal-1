// Live events the caller is invited to: on now, and coming up.
//
//   GET -> { events: [{ id, title, description, startsAt, endsAt, phase, embedUrl }] }
//
// `embedUrl` is null until shortly before the start (lib/features/live.js).
import { requireViewerCtx } from '../../lib/portal';
import { allowMethods, attempt } from '../../lib/features/http';
import { eventView, isFor } from '../../lib/features/live';
import { listEvents } from '../../lib/features/liveStore';
import { withMonitorApi } from '../../lib/monitor';

async function handler(req, res) {
  const ctx = await requireViewerCtx(req, res);
  if (!ctx) return;
  if (!allowMethods(req, res, ['GET'])) return;
  await attempt(res, 'Could not load live events', async () => {
    const events = (await listEvents()).filter((event) => isFor(event, ctx)).map((event) => eventView(event));
    return res.json({ events: events.filter((event) => event.phase !== 'over') });
  });
}

export default withMonitorApi(handler);
