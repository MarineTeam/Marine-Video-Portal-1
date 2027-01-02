// Who signed up for an event, and who came.
//
//   GET ?id=...                   -> { people: [{ email, name, state, came }], places, poster }
//   POST { id, email, came }      -> { ok }   check someone in by hand, or undo it
//   POST { id, remove: email }    -> { ok }   take them off the list
//
// Shows addresses, so it needs the capability to read the viewer list as well as
// the one that schedules events.
import { appBaseUrl, audit, ctxForEmail, normalizeEmail, requireStaffCtx } from '../../../lib/portal';
import { allowMethods, attempt, text } from '../../../lib/features/http';
import { namesOf } from '../../../lib/features/groupSpaces';
import { tellPromoted } from '../../../lib/features/liveFollow';
import { getEvent } from '../../../lib/features/liveStore';
import { attendedOf, checkIn, checkInCode, signupsFor, undoCheckIn, withdraw } from '../../../lib/features/signups';
import { withMonitorApi } from '../../../lib/monitor';

async function handler(req, res) {
  const staff = await requireStaffCtx(req, res, 'videosManage', { unscoped: true });
  if (!staff) return;
  if (!staff.can('viewersRead')) return res.status(403).json({ error: 'Your role cannot see who the viewers are' });
  if (!allowMethods(req, res, ['GET', 'POST'])) return;
  await attempt(res, 'Could not update the sign-ups', async () => {
    const event = await getEvent(text(req.method === 'POST' ? req.body?.id : req.query.id));
    if (!event?.signup) return res.status(404).json({ error: 'Not found' });
    if (req.method === 'GET') {
      const [signed, came] = await Promise.all([signupsFor(event.id), attendedOf(event.id)]);
      const walkIns = Object.keys(came).filter((email) => !signed.includes(email));
      const names = await namesOf([...signed, ...walkIns]);
      const row = (state) => (email, i) => ({
        email,
        name: names[email] || '',
        state: state || (event.places && i >= event.places ? 'waiting' : 'going'),
        came: came[email] || null,
      });
      const code = checkInCode(event.id);
      return res.json({
        people: [...signed.map(row()), ...walkIns.map(row('came without signing up'))],
        places: event.places,
        poster: code && appBaseUrl() ? `${appBaseUrl()}/checkin/${event.id}?code=${code}` : null,
      });
    }
    if (typeof req.body.remove === 'string') {
      const email = normalizeEmail(req.body.remove);
      const promoted = await withdraw(event, email);
      await audit(staff.email, 'live.signup.remove', `${event.title}: ${email}`);
      if (promoted) await tellPromoted(event, [promoted]);
      return res.json({ ok: true });
    }
    const email = normalizeEmail(text(req.body.email));
    if (!email || !(await ctxForEmail(email))) return res.status(404).json({ error: 'They are not a viewer here' });
    if (req.body.came === false) await undoCheckIn(event.id, email);
    else await checkIn(event.id, email);
    return res.json({ ok: true });
  });
}

export default withMonitorApi(handler);
