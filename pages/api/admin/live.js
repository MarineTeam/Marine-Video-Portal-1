// Scheduling live events.
//
//   GET -> { events }   POST { id?, title, description, startsAt, endsAt, location, embedUrl, groupIds, ... } -> { event }
//   POST { id, tell: true } -> { ok }   notify everyone it is for, now
//   DELETE ?id=... -> { ok }
//
// Needs the capability to manage videos, library-wide. The address is checked
// against a list of known services before it is stored: it ends up in a frame
// on a signed-in page.
import { allowHourly, anyVideo, audit, listGroups, requireStaffCtx } from '../../../lib/portal';
import { allowMethods, attempt, text } from '../../../lib/features/http';
import { cleanEvent, phaseOf } from '../../../lib/features/live';
import { forgetAsking } from '../../../lib/features/liveAsk';
import { forgetEvent } from '../../../lib/features/liveExtras';
import { forgetFollowUps, tellPromoted } from '../../../lib/features/liveFollow';
import { announceEvent } from '../../../lib/features/liveRemind';
import { deleteEvent, getEvent, listEvents, saveEvent } from '../../../lib/features/liveStore';
import { sourceOf } from '../../../lib/features/recordings';
import { forgetRota } from '../../../lib/features/rota';
import { limitRecording } from '../../../lib/features/review';
import { forgetSignups, signupsFor } from '../../../lib/features/signups';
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
      await forgetEvent(event.id);
      await forgetAsking(event.id);
      await forgetSignups(event.id);
      await forgetFollowUps(event.id);
      await forgetRota(event.id);
      await audit(staff.email, 'live.delete', event.title);
      return res.json({ ok: true });
    }
    if (req.body?.tell === true) {
      const event = await getEvent(text(req.body.id));
      if (!event || phaseOf(event) === 'over') return res.status(404).json({ error: 'Not found' });
      if (!(await allowHourly('livetell', event.id, 3))) {
        return res.status(429).json({ error: 'People have just been told. Leave it a while.' });
      }
      await announceEvent(event);
      await audit(staff.email, 'live.tell', event.title);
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
    if (cleaned.event.recordingId && !(await anyVideo(cleaned.event.recordingId))) {
      return res.status(400).json({ error: 'That recording no longer exists' });
    }
    const id = text(req.body?.id);
    const before = id ? await getEvent(id) : null;
    const saved = await saveEvent(cleaned.event, id || null);
    if (!saved.ok) return res.status(409).json({ error: saved.error });
    // Streamed from a video already in this library: for these groups only from
    // now, not from when the recording is looked for.
    const source = saved.event.record && saved.event.groupIds.length ? sourceOf(saved.event.embedUrl) : null;
    if (source?.kind === 'here') await limitRecording(source.id, saved.event.groupIds);
    await audit(staff.email, id ? 'live.update' : 'live.create', `${saved.event.title} (${saved.event.startsAt})`);
    // More places than before: whoever was waiting for them is told.
    if (before?.places && saved.event.signup && saved.event.places !== before.places) {
      await tellPromoted(saved.event, (await signupsFor(id)).slice(before.places, saved.event.places || undefined).slice(0, 200));
    }
    return res.json({ event: saved.event });
  });
}

export default withMonitorApi(handler);
