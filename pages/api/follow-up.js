// A group leader's follow-up list (lib/features/followup.js).
//
//   GET               -> { on }      for the notice on everyone's activity page
//   GET ?group=...    -> { on, people, unnamed }
//   POST { group, person, text | done }     DELETE ?group=...&note=...
//
// Leaders of that group only; to anyone else the group does not exist. People
// are shown by the name they go by here, and someone with none is counted. What
// staff wrote is not shown to leaders.
import { listGroups, requireViewerCtx, sessionDisplayName } from '../../lib/portal';
import { allowMethods, attempt, text } from '../../lib/features/http';
import { addNote, dropNote, followUpList, followUpOn, isDone, listNotes, markDone, personToken } from '../../lib/features/followup';
import { namesOf, spaceFor } from '../../lib/features/groupSpaces';
import { withMonitorApi } from '../../lib/monitor';

async function handler(req, res) {
  const ctx = await requireViewerCtx(req, res);
  if (!ctx) return;
  if (!allowMethods(req, res, ['GET', 'POST', 'DELETE'])) return;
  await attempt(res, 'Could not load the follow-up list', async () => {
    const on = await followUpOn();
    const groupId = text(req.method === 'POST' ? req.body?.group : req.query.group);
    if (req.method === 'GET' && (!groupId || !on)) return res.json({ on });
    const space = on && groupId ? await spaceFor(ctx, groupId) : null;
    const group = space?.leader ? (await listGroups()).find((g) => g.id === groupId) : null;
    if (!group) return res.status(404).json({ error: 'Not found' });
    const members = group.members.filter((email) => email !== ctx.email);
    const notes = (await listNotes()).filter((n) => n.groupId === groupId && members.includes(n.about));

    if (req.method === 'GET') {
      const [rows, names] = await Promise.all([followUpList({ only: members }), namesOf(members)]);
      const named = rows.filter((row) => names[row.email]);
      return res.json({
        on,
        unnamed: rows.length - named.length,
        people: named.map((row) => ({
          person: personToken(groupId, row.email),
          name: names[row.email],
          reasons: row.reasons,
          done: isDone(row),
          notes: notes.filter((n) => n.about === row.email).map((n) => ({ id: n.id, name: n.name, text: n.text, at: n.at, mine: n.by === ctx.email })),
        })),
      });
    }
    if (req.method === 'DELETE') {
      const note = notes.find((n) => n.id === text(req.query.note) && n.by === ctx.email);
      if (!note) return res.status(404).json({ error: 'Not found' });
      await dropNote(note.id);
      return res.json({ ok: true });
    }
    const about = members.find((email) => personToken(groupId, email) === text(req.body.person));
    if (!about) return res.status(404).json({ error: 'Not found' });
    if (typeof req.body.done === 'boolean') {
      await markDone(about, req.body.done);
      return res.json({ ok: true });
    }
    const name = await sessionDisplayName(req, res, ctx.email);
    const ok = await addNote({ about, groupId, name, by: ctx.email, text: req.body.text });
    return ok ? res.json({ ok: true }) : res.status(400).json({ error: 'Write something first' });
  });
}

export default withMonitorApi(handler);
