// The whole portal's follow-up list.
//
//   GET -> { on, canChange, people }
//   POST { on }                      owners only: it changes what people are told
//   POST { email, text | done }      DELETE ?note=...
//
// Needs reading the viewer list, library-wide. Includes what leaders wrote.
import { audit, listViewers, normalizeEmail, requireStaffCtx, sessionDisplayName } from '../../../lib/portal';
import { allowMethods, attempt, text } from '../../../lib/features/http';
import { addNote, dropNote, followUpList, followUpOn, isDone, listNotes, markDone, setFollowUp } from '../../../lib/features/followup';
import { namesOf } from '../../../lib/features/groupSpaces';
import { withMonitorApi } from '../../../lib/monitor';

async function handler(req, res) {
  const staff = await requireStaffCtx(req, res, 'viewersRead', { unscoped: true });
  if (!staff) return;
  if (!allowMethods(req, res, ['GET', 'POST', 'DELETE'])) return;
  await attempt(res, 'Could not load the follow-up list', async () => {
    const on = await followUpOn();
    if (req.method === 'GET') {
      if (!on) return res.json({ on, canChange: staff.owner, people: [] });
      const [rows, notes] = await Promise.all([followUpList(), listNotes()]);
      const names = await namesOf(rows.map((r) => r.email));
      return res.json({
        on,
        canChange: staff.owner,
        people: rows.map((row) => ({
          email: row.email,
          name: names[row.email] || '',
          reasons: row.reasons,
          lastSeen: row.lastSeen,
          done: isDone(row),
          notes: notes.filter((n) => n.about === row.email).map((n) => ({ id: n.id, name: n.name, text: n.text, at: n.at })),
        })),
      });
    }
    if (req.method === 'POST' && typeof req.body?.on === 'boolean') {
      if (!staff.owner) return res.status(403).json({ error: 'Only an owner can turn this on or off' });
      await setFollowUp(req.body.on);
      await audit(staff.email, 'followup.setting', req.body.on ? 'on' : 'off');
      return res.json({ ok: true });
    }
    if (!on) return res.status(404).json({ error: 'Not found' });
    if (req.method === 'DELETE') {
      await dropNote(text(req.query.note));
      return res.json({ ok: true });
    }
    const about = normalizeEmail(text(req.body?.email));
    if (!(await listViewers()).some((v) => v.email === about)) return res.status(404).json({ error: 'That person is not on the viewer list' });
    if (typeof req.body.done === 'boolean') {
      await markDone(about, req.body.done);
      return res.json({ ok: true });
    }
    const name = await sessionDisplayName(req, res, staff.email);
    const ok = await addNote({ about, groupId: null, name, by: staff.email, text: req.body.text });
    return ok ? res.json({ ok: true }) : res.status(400).json({ error: 'Write something first' });
  });
}

export default withMonitorApi(handler);
