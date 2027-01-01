// Scheduling live events.
//
//   GET -> { events }   POST { id?, title, description, startsAt, endsAt, embedUrl, groupIds } -> { event }
//   DELETE ?id=... -> { ok }
//
// Needs the capability to manage videos, library-wide. The address is checked
// against a list of known services before it is stored: it ends up in a frame
// on a signed-in page.
import { audit, listGroups, requireStaffCtx } from '../../../lib/portal';
import { allowMethods, attempt, text } from '../../../lib/features/http';
import { cleanEvent } from '../../../lib/features/live';
import { deleteEvent, listEvents, saveEvent } from '../../../lib/features/liveStore';
import { withMonitorApi } from '../../../lib/monitor';

async function handler(req, res) {
  const staff = await requireStaffCtx(req, res, 'videosManage', { unscoped: true });
  if (!staff) return;
  if (!allowMethods(req, res, ['GET', 'POST', 'DELETE'])) return;
  await attempt(res, 'Could not update live events', async () => {
    if (req.method === 'GET') return res.json({ events: await listEvents() });
    if (req.method === 'DELETE') {
      const event = (await listEvents()).find((e) => e.id === text(req.query.id));
      if (!event) return res.status(404).json({ error: 'Not found' });
      await deleteEvent(event.id);
      await audit(staff.email, 'live.delete', event.title);
      return res.json({ ok: true });
    }
    const cleaned = cleanEvent(req.body);
    if (!cleaned.ok) return res.status(400).json({ error: cleaned.error });
    // An unknown group would quietly hide the event from everyone meant to
    // see it, and no group at all means everyone — so neither is guessed at.
    const known = new Set((await listGroups()).map((g) => g.id));
    if (!cleaned.event.groupIds.every((g) => known.has(g))) {
      return res.status(400).json({ error: 'One of those groups no longer exists' });
    }
    const id = text(req.body?.id);
    const saved = await saveEvent(cleaned.event, id || null);
    if (!saved.ok) return res.status(409).json({ error: saved.error });
    await audit(staff.email, id ? 'live.update' : 'live.create', `${saved.event.title} (${saved.event.startsAt})`);
    return res.json({ event: saved.event });
  });
}

export default withMonitorApi(handler);
