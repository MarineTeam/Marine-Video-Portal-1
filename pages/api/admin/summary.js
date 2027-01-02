// The written summary under a video.
//
//   GET ?video=...            -> { text, ai }
//   POST { video, text }      -> { text }   save, or clear when empty
//   POST { video, draft: true } -> { text } a suggestion, saved nowhere
//
// Staff limited to a group may do this for their own videos. Drafting sends
// that video's transcript to the AI service (lib/features/ai.js).
import { allowHourly, anyVideo, audit, requireStaffCtx } from '../../../lib/portal';
import { aiOn, takeFromToday } from '../../../lib/features/ai';
import { allowMethods, attempt, text } from '../../../lib/features/http';
import { draftSummary, saveSummary, summaryOf } from '../../../lib/features/summaries';
import { withMonitorApi } from '../../../lib/monitor';

export const config = { maxDuration: 60 };

async function handler(req, res) {
  const staff = await requireStaffCtx(req, res, 'videosManage');
  if (!staff) return;
  if (!allowMethods(req, res, ['GET', 'POST'])) return;
  await attempt(res, 'Could not update the summary', async () => {
    const video = await anyVideo(text(req.method === 'GET' ? req.query.video : req.body?.video));
    if (!video || !staff.videoAllowed(video)) return res.status(404).json({ error: 'Not found' });
    if (req.method === 'GET') return res.json({ text: (await summaryOf(video.guid)) || '', ai: aiOn() });
    if (req.body.draft === true) {
      if (!aiOn()) return res.status(409).json({ error: 'Drafting is not set up yet' });
      if (!(await allowHourly('draft', staff.email, 30)) || !(await takeFromToday())) {
        return res.status(429).json({ error: 'That is the limit for now. Try again later.' });
      }
      const draft = await draftSummary(video);
      return draft.ok ? res.json({ text: draft.text }) : res.status(502).json({ error: draft.error });
    }
    if (typeof req.body.text !== 'string') return res.status(400).json({ error: 'Write the summary' });
    const saved = await saveSummary(video.guid, req.body.text);
    await audit(staff.email, saved ? 'summary.update' : 'summary.delete', video.title);
    return res.json({ text: saved });
  });
}

export default withMonitorApi(handler);
