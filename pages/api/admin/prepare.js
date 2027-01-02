// Getting new videos ready (lib/features/prepare.js).
//
//   GET                       -> { videos, ai }
//   POST { video, draft: true } -> { draft }   a suggestion, saved nowhere
//   POST { video, save: { title, summary, speakers, topics, chapters, questions } } -> { ok }
//   POST { video, done: true }  -> { ok }      set aside without changing it
//
// Drafting sends that video's transcript to the AI service (lib/features/ai.js).
import { allowHourly, allVideos, anyVideo, audit, requireStaffCtx } from '../../../lib/portal';
import { aiOn, takeFromToday } from '../../../lib/features/ai';
import { allowMethods, attempt, text } from '../../../lib/features/http';
import { applyDetails, draftAll, setAside, waiting } from '../../../lib/features/prepare';
import { parseClock } from '../../../lib/features/util';
import { withMonitorApi } from '../../../lib/monitor';

export const config = { maxDuration: 60 };

// '12:30 The second half' per line. -> { chapters } or { line } that is wrong.
function readChapters(raw) {
  const chapters = [];
  for (const line of text(raw).split('\n').map((l) => l.trim()).filter(Boolean)) {
    const space = line.indexOf(' ');
    const at = space > 0 ? parseClock(line.slice(0, space)) : null;
    if (at === null) return { line };
    chapters.push({ at, label: line.slice(space + 1) });
  }
  return { chapters };
}

async function handler(req, res) {
  const staff = await requireStaffCtx(req, res, 'videosManage', { unscoped: true });
  if (!staff) return;
  if (!allowMethods(req, res, ['GET', 'POST'])) return;
  await attempt(res, 'Could not prepare the video', async () => {
    if (req.method === 'GET') return res.json({ videos: await waiting(await allVideos()), ai: aiOn() });
    const video = await anyVideo(text(req.body?.video));
    if (!video) return res.status(404).json({ error: 'Not found' });
    if (req.body.done === true) {
      await setAside(video.guid);
      return res.json({ ok: true });
    }
    if (req.body.draft === true) {
      if (!aiOn()) return res.status(409).json({ error: 'Drafting is not set up yet' });
      if (!(await allowHourly('draft', staff.email, 30)) || !(await takeFromToday())) {
        return res.status(429).json({ error: 'That is the limit for now. Try again later.' });
      }
      const result = await draftAll(video);
      return result.ok ? res.json({ draft: result.draft }) : res.status(502).json({ error: result.error });
    }
    const save = req.body.save;
    if (!save || typeof save !== 'object') return res.status(400).json({ error: 'Nothing to save' });
    const read = readChapters(save.chapters);
    if (read.line) return res.status(400).json({ error: `Start each chapter with its time: "${read.line.slice(0, 60)}"` });
    await applyDetails(video, { ...save, chapters: read.chapters });
    await setAside(video.guid);
    await audit(staff.email, 'video.prepare', text(save.title) || video.title);
    return res.json({ ok: true });
  });
}

export default withMonitorApi(handler);
