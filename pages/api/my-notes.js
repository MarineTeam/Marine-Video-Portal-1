// The caller's own notes. There is no way to ask for anyone else's: no field
// names a person, for staff either.
//
//   GET ?video=...          -> { notes } on that video
//   GET                     -> { videos: [{ guid, title, notes }] } everything;
//                              `title` is null for one they can no longer watch
//   POST { video, at, text } -> { note }
//   DELETE ?video=...&id=... -> { ok }
import { allowHourly, requireViewerCtx, visibleVideo, visibleVideos } from '../../lib/portal';
import { allowMethods, attempt, text } from '../../lib/features/http';
import { addNote, allNotes, deleteNote, notesOn } from '../../lib/features/myNotes';
import { isGuid } from '../../lib/features/util';
import { withMonitorApi } from '../../lib/monitor';

async function handler(req, res) {
  const ctx = await requireViewerCtx(req, res);
  if (!ctx) return;
  if (!allowMethods(req, res, ['GET', 'POST', 'DELETE'])) return;
  const guid = text(req.method === 'POST' ? req.body?.video : req.query.video);
  if (guid ? !isGuid(guid) : req.method !== 'GET') return res.status(400).json({ error: 'Bad video id' });

  if (req.method === 'GET') {
    return attempt(res, 'Could not load your notes', async () => {
      // No check on the video: these are the caller's own words.
      if (guid) return res.json({ notes: await notesOn(ctx.email, guid) });
      const notes = await allNotes(ctx.email);
      const guids = Object.keys(notes);
      if (!guids.length) return res.json({ videos: [] });
      const titles = new Map((await visibleVideos(ctx)).videos.map((v) => [v.guid, v.title]));
      const latest = (id) => Math.max(...notes[id].map((n) => n.written));
      guids.sort((a, b) => latest(b) - latest(a));
      return res.json({ videos: guids.map((id) => ({ guid: id, title: titles.get(id) || null, notes: notes[id] })) });
    });
  }

  if (!(await allowHourly('mynotes', ctx.email, 240))) {
    return res.status(429).json({ error: 'Too many changes — try again shortly' });
  }
  return attempt(res, 'Could not save your notes', async () => {
    if (req.method === 'DELETE') {
      const gone = await deleteNote(ctx.email, guid, text(req.query.id));
      return gone ? res.json({ ok: true }) : res.status(404).json({ error: 'Not found' });
    }
    if (!(await visibleVideo(ctx, guid))) return res.status(404).json({ error: 'Not found' });
    const result = await addNote(ctx.email, guid, { at: req.body?.at, text: req.body?.text });
    return result.ok ? res.json({ note: result.note }) : res.status(400).json({ error: result.error });
  });
}

export default withMonitorApi(handler);
