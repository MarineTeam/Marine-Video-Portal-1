// Writing a video's sermon notes.
//
//   GET -> { videos: [guid] }      GET ?video=... -> { text }
//   POST { video, text } -> { ok, blanks }   an empty text takes them away
import { allVideos, anyVideo, audit, requireStaffCtx } from '../../../lib/portal';
import { allowMethods, attempt, text } from '../../../lib/features/http';
import { cleanOutline } from '../../../lib/features/outlineRules';
import { outlinedVideos, outlineText, saveOutline } from '../../../lib/features/outlines';
import { withMonitorApi } from '../../../lib/monitor';

async function handler(req, res) {
  const staff = await requireStaffCtx(req, res, 'videosManage');
  if (!staff) return;
  if (!allowMethods(req, res, ['GET', 'POST'])) return;
  await attempt(res, 'Could not save the notes', async () => {
    const wanted = text(req.method === 'POST' ? req.body?.video : req.query.video);
    if (req.method === 'GET' && !wanted) {
      const [have, videos] = await Promise.all([outlinedVideos(), allVideos()]);
      return res.json({ videos: videos.filter((v) => have.includes(v.guid) && staff.videoAllowed(v)).map((v) => v.guid) });
    }
    const video = await anyVideo(wanted);
    if (!video || !staff.videoAllowed(video)) return res.status(404).json({ error: 'That video no longer exists' });
    if (req.method === 'GET') return res.json({ text: await outlineText(video.guid) });
    const cleaned = cleanOutline(req.body?.text);
    if (!cleaned.ok) return res.status(400).json({ error: cleaned.error });
    await saveOutline(video.guid, cleaned.text);
    await audit(staff.email, cleaned.text ? 'outline.save' : 'outline.delete', video.title);
    return res.json({ ok: true, blanks: cleaned.blanks });
  });
}

export default withMonitorApi(handler);
