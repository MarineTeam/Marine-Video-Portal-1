// Checking in at an event, from the code on its poster.
//
//   GET ?id=...&code=...      -> { title, open, done }
//   POST { id, code }         -> { title }
//
// The code proves the poster, the sign-in proves the person, and it works only
// around the time of the event. Nobody needs to have signed up first.
import { requireViewerCtx } from '../../lib/portal';
import { allowMethods, attempt, text } from '../../lib/features/http';
import { checkInOpen, isFor } from '../../lib/features/live';
import { getEvent } from '../../lib/features/liveStore';
import { checkIn, checkInCodeIs, hasAttended } from '../../lib/features/signups';
import { withMonitorApi } from '../../lib/monitor';

async function handler(req, res) {
  const ctx = await requireViewerCtx(req, res);
  if (!ctx) return;
  if (!allowMethods(req, res, ['GET', 'POST'])) return;
  await attempt(res, 'Could not check you in', async () => {
    const source = req.method === 'POST' ? req.body : req.query;
    const event = await getEvent(text(source?.id));
    if (!event || !event.signup || !isFor(event, ctx) || !checkInCodeIs(event.id, text(source.code))) {
      return res.status(404).json({ error: 'Not found' });
    }
    const open = checkInOpen(event);
    if (req.method === 'GET') {
      return res.json({ title: event.title, startsAt: event.startsAt, open, done: await hasAttended(event.id, ctx.email) });
    }
    if (!open) return res.status(409).json({ error: 'Checking in opens two hours before the start' });
    await checkIn(event.id, ctx.email);
    return res.json({ title: event.title });
  });
}

export default withMonitorApi(handler);
