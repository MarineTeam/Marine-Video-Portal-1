// Opening a page for a group, and choosing who leads it.
//
//   GET -> { groups: [{ id, name, members: [email], open, leaders }] }
//   POST { id, leaders } -> { ok }      DELETE ?id=... -> { ok } and its posts
//
// A leader is shown how each member is getting on, so appointing one needs both
// managing groups and reading the viewer list, library-wide.
import { audit, listGroups, listViewers, requireStaffCtx } from '../../../lib/portal';
import { allowMethods, attempt, text } from '../../../lib/features/http';
import { cleanLeaders, forgetSpace, listSpaces, openSpace } from '../../../lib/features/groupSpaces';
import { withMonitorApi } from '../../../lib/monitor';

async function handler(req, res) {
  const staff = await requireStaffCtx(req, res, 'groupsManage', { unscoped: true });
  if (!staff) return;
  if (!staff.can('viewersRead')) return res.status(403).json({ error: 'Forbidden' });
  if (!allowMethods(req, res, ['GET', 'POST', 'DELETE'])) return;
  await attempt(res, 'Could not update the group page', async () => {
    const groups = await listGroups();
    if (req.method === 'GET') {
      const spaces = await listSpaces();
      return res.json({
        groups: groups.map((g) => ({ id: g.id, name: g.name, members: g.members, open: Boolean(spaces[g.id]), leaders: spaces[g.id]?.leaders || [] })),
      });
    }
    const group = groups.find((g) => g.id === text(req.method === 'POST' ? req.body?.id : req.query.id));
    if (!group) return res.status(404).json({ error: 'That group no longer exists' });
    if (req.method === 'DELETE') {
      await forgetSpace(group.id);
      await audit(staff.email, 'groupspace.close', group.name);
      return res.json({ ok: true });
    }
    const leaders = cleanLeaders(req.body?.leaders);
    const viewers = new Set((await listViewers()).map((v) => v.email));
    const stranger = leaders.find((email) => !viewers.has(email));
    if (stranger) return res.status(400).json({ error: `${stranger} is not on the viewer list` });
    await openSpace(group.id, leaders);
    await audit(staff.email, 'groupspace.open', `${group.name} (${leaders.length} leaders)`);
    return res.json({ ok: true });
  });
}

export default withMonitorApi(handler);
