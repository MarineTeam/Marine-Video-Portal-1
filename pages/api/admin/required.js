// Required viewing: what is asked of which groups, and who has done it.
//
//   GET           -> { required }
//   GET ?id=...   -> { report: { videos, members } }
//   POST { id?, title, note, groupIds, videoIds, due } -> { required }
//   DELETE ?id=... -> { ok }
//
// Needs groups (it addresses them) AND the viewer list (the report names
// people). Not for group-scoped staff.
import {
  allVideos,
  audit,
  ctxForEmail,
  listGroups,
  loadLibrary,
  requireStaffCtx,
  visibleFrom,
} from '../../../lib/portal';
import {
  cleanAssignment,
  deleteAssignment,
  getAssignment,
  listAssignments,
  memberProgress,
  saveAssignment,
} from '../../../lib/features/assignments';
import { allowMethods, attempt, text } from '../../../lib/features/http';
import { inBatches } from '../../../lib/features/util';
import { watchingOf } from '../../../lib/features/watchedStore';
import { withMonitorApi } from '../../../lib/monitor';

const MAX_MEMBERS = 500;
export const config = { maxDuration: 60 };

async function report(assignment) {
  const [groups, library] = await Promise.all([listGroups(), loadLibrary()]);
  const all = [
    ...new Set(groups.filter((g) => assignment.groupIds.includes(g.id)).flatMap((g) => g.members)),
  ].sort();
  const emails = all.slice(0, MAX_MEMBERS);
  const read = await inBatches(emails, 8, async (email) => {
    const ctx = await ctxForEmail(email);
    if (!ctx) return null; // in the group but not approved
    const [visible, watching] = await Promise.all([visibleFrom(library, ctx), watchingOf(email)]);
    return memberProgress(assignment, new Set(visible.map((v) => v.guid)), watching);
  });
  const members = emails.map((email, i) => ({
    email,
    ...(read[i].error ? { problem: 'Could not read' } : read[i].value || { problem: 'Not approved' }),
  }));
  const titles = new Map((await allVideos()).map((v) => [v.guid, v.title]));
  return {
    videos: assignment.videoIds.map((guid) => ({ guid, title: titles.get(guid) || 'Not available' })),
    members,
    left: all.length - emails.length,
  };
}

async function handler(req, res) {
  const staff = await requireStaffCtx(req, res, 'groupsManage', { unscoped: true });
  if (!staff) return;
  if (!staff.can('viewersRead')) return res.status(403).json({ error: 'Forbidden' });
  if (!allowMethods(req, res, ['GET', 'POST', 'DELETE'])) return;
  await attempt(res, 'Could not update required viewing', async () => {
    const id = text(req.method === 'POST' ? req.body?.id : req.query.id);
    if (req.method === 'POST') {
      const cleaned = cleanAssignment(req.body);
      if (!cleaned.ok) return res.status(400).json({ error: cleaned.error });
      const known = new Set((await listGroups()).map((g) => g.id));
      if (!cleaned.assignment.groupIds.every((g) => known.has(g))) {
        return res.status(400).json({ error: 'One of those groups no longer exists' });
      }
      const saved = await saveAssignment(cleaned.assignment, id || null);
      if (!saved.ok) return res.status(409).json({ error: saved.error });
      await audit(staff.email, id ? 'required.update' : 'required.create', saved.assignment.title);
      return res.json({ required: saved.assignment });
    }
    if (req.method === 'GET' && !id) return res.json({ required: await listAssignments() });
    const assignment = await getAssignment(id);
    if (!assignment) return res.status(404).json({ error: 'Not found' });
    if (req.method === 'GET') return res.json({ report: await report(assignment) });
    await deleteAssignment(assignment.id);
    await audit(staff.email, 'required.delete', assignment.title);
    return res.json({ ok: true });
  });
}

export default withMonitorApi(handler);
