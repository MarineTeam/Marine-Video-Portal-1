// Planning who serves at an event.
//
//   GET               -> { events: [{ id, title, startsAt, over, roles, short }] }
//   GET ?event=...    -> { roles, people, viewers }
//   POST { event, roles }               the roles, and how many each needs
//   POST { event, copyFrom }            the roles of another event
//   POST { event, role, email }         ask somebody
//   DELETE ?event=&role=&email=         take somebody off
//
// Lists people by address, so it needs reading the viewer list as well as
// managing videos, library-wide.
import { audit, listViewers, normalizeEmail, requireStaffCtx } from '../../../lib/portal';
import { allowMethods, attempt, text } from '../../../lib/features/http';
import { namesOf } from '../../../lib/features/groupSpaces';
import { phaseOf } from '../../../lib/features/live';
import { getEvent, listEvents } from '../../../lib/features/liveStore';
import { askToServe, cleanRoles, isRole, removeFrom, rotaOf, saveRoles } from '../../../lib/features/rota';
import { inBatches } from '../../../lib/features/util';
import { withMonitorApi } from '../../../lib/monitor';

const LATELY_MS = 60 * 24 * 3600 * 1000;

async function handler(req, res) {
  const staff = await requireStaffCtx(req, res, 'videosManage', { unscoped: true });
  if (!staff) return;
  if (!staff.can('viewersRead')) return res.status(403).json({ error: 'Forbidden' });
  if (!allowMethods(req, res, ['GET', 'POST', 'DELETE'])) return;
  await attempt(res, 'Could not update the rota', async () => {
    const wanted = text(req.method === 'POST' ? req.body?.event : req.query.event);
    if (req.method === 'GET') {
      const events = await listEvents();
      const rotas = new Map(
        (await inBatches(events, 8, async (e) => [e.id, await rotaOf(e.id)])).map((r) => {
          if (r.error) throw r.error;
          return r.value;
        })
      );
      if (!wanted) {
        return res.json({
          events: events.map((e) => {
            const { roles, people } = rotas.get(e.id);
            const yes = (role) => people.filter((p) => p.roleId === role.id && p.state === 'yes').length;
            return {
              id: e.id,
              title: e.title,
              startsAt: e.startsAt,
              over: phaseOf(e) === 'over',
              roles: roles.length,
              short: roles.reduce((n, role) => n + Math.max(0, role.need - yes(role)), 0),
            };
          }),
        });
      }
      if (!rotas.has(wanted)) return res.status(404).json({ error: 'That event no longer exists' });
      const viewers = (await listViewers()).map((v) => v.email);
      const names = await namesOf(viewers);
      // How often each has served lately, so the same few are not always asked.
      const lately = {};
      for (const e of events) {
        if (Math.abs(Date.parse(e.startsAt) - Date.now()) > LATELY_MS) continue;
        for (const p of rotas.get(e.id).people) if (p.state === 'yes') lately[p.email] = (lately[p.email] || 0) + 1;
      }
      const { roles, people } = rotas.get(wanted);
      return res.json({
        roles,
        people: people.map((p) => ({ role: p.roleId, email: p.email, name: names[p.email] || '', state: p.state, swap: p.swap })),
        viewers: viewers.map((email) => ({ email, name: names[email] || '', lately: lately[email] || 0 })),
      });
    }

    const event = await getEvent(wanted);
    if (!event) return res.status(404).json({ error: 'That event no longer exists' });
    const rota = await rotaOf(event.id);
    if (req.method === 'DELETE') {
      await removeFrom(event.id, text(req.query.role), normalizeEmail(text(req.query.email)));
      return res.json({ ok: true });
    }
    if (req.body.roles || req.body.copyFrom) {
      const from = req.body.copyFrom ? (await rotaOf(text(req.body.copyFrom))).roles.map(({ name, need }) => ({ name, need })) : req.body.roles;
      if (req.body.copyFrom && (!from.length || rota.roles.length)) return res.status(400).json({ error: 'There is nothing to copy' });
      const cleaned = cleanRoles(from, rota.roles);
      if (!cleaned.ok) return res.status(400).json({ error: cleaned.error });
      await saveRoles(event.id, cleaned.roles);
      await audit(staff.email, 'rota.roles', event.title);
      return res.json({ ok: true });
    }
    const role = isRole(rota, text(req.body.role));
    if (!role) return res.status(404).json({ error: 'That role no longer exists' });
    if (phaseOf(event) === 'over') return res.status(400).json({ error: 'That event is over' });
    const email = normalizeEmail(text(req.body.email));
    if (!(await listViewers()).some((v) => v.email === email)) return res.status(400).json({ error: 'That person is not on the viewer list' });
    if (!(await askToServe(event, role, email, staff.email))) return res.status(409).json({ error: 'They have already been asked' });
    await audit(staff.email, 'rota.ask', `${email}: ${role.name}, ${event.title}`);
    return res.json({ ok: true });
  });
}

export default withMonitorApi(handler);
