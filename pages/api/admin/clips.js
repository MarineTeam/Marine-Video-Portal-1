// Short upright clips for social media (lib/features/mediaJobs.js).
//
//   GET -> { ready, ai, job, clips }
//   POST { video, suggest: true }                          -> { ideas }
//   POST { video, title, start, end, fit, captions }       ask for one
//   POST { id, approve: true }       DELETE ?id=...
import { allowHourly, allVideos, anyVideo, audit, requireStaffCtx, watchHref } from '../../../lib/portal';
import { aiOn, takeFromToday } from '../../../lib/features/ai';
import { clipIdeas } from '../../../lib/features/clipIdeas';
import { allowMethods, attempt, text } from '../../../lib/features/http';
import { approveClip, askClip, clipUrl, dropClip, FITS, getClip, lastRun, listClips, MAX_CLIP, mediaReady, MIN_CLIP } from '../../../lib/features/mediaJobs';
import { cleanLine } from '../../../lib/features/util';
import { withMonitorApi } from '../../../lib/monitor';

export const config = { maxDuration: 60 };

async function handler(req, res) {
  const staff = await requireStaffCtx(req, res, 'videosManage');
  if (!staff) return;
  if (!allowMethods(req, res, ['GET', 'POST', 'DELETE'])) return;
  await attempt(res, 'Could not update the clips', async () => {
    const mine = async (guid) => {
      const video = await anyVideo(guid);
      return video && staff.videoAllowed(video) ? video : null;
    };
    if (req.method === 'GET') {
      const videos = new Map((await allVideos()).filter((v) => staff.videoAllowed(v)).map((v) => [v.guid, v.title]));
      const clips = (await listClips()).filter((c) => videos.has(c.guid));
      return res.json({
        ready: mediaReady(),
        ai: aiOn(),
        job: await lastRun(),
        clips: clips.map(({ id, guid, title, start, end, state }, i) => ({
          id, guid, video: videos.get(guid), title, start, end, state, url: clipUrl(clips[i]),
        })),
      });
    }
    const body = req.method === 'POST' ? req.body || {} : req.query;
    if (body.id) {
      const clip = await getClip(text(body.id));
      if (!clip || !(await mine(clip.guid))) return res.status(404).json({ error: 'Not found' });
      if (req.method === 'DELETE') await dropClip(clip.id);
      else if (!(await approveClip(clip.id, staff.email))) return res.status(409).json({ error: 'It is not ready to approve' });
      await audit(staff.email, req.method === 'DELETE' ? 'clip.delete' : 'clip.approve', clip.title);
      return res.json({ ok: true });
    }
    const video = await mine(text(body.video));
    if (!video) return res.status(404).json({ error: 'Not found' });
    if (body.suggest === true) {
      if (!aiOn()) return res.status(409).json({ error: 'Suggestions need the AI to be set up' });
      if (!(await allowHourly('clipideas', staff.email, 20)) || !(await takeFromToday())) {
        return res.status(429).json({ error: 'That is the limit for now. Try again later.' });
      }
      const result = await clipIdeas(video);
      return result.ok ? res.json({ ideas: result.clips.map((c) => ({ ...c, url: `${watchHref(video.guid)}?t=${Math.floor(c.start)}` })) }) : res.status(502).json({ error: result.error });
    }
    if (!mediaReady()) return res.status(409).json({ error: 'Clips are not set up yet' });
    const [start, end] = [Number(body.start), Number(body.end)];
    const title = cleanLine(body.title, 100);
    if (!title) return res.status(400).json({ error: 'Give the clip a name' });
    if (!(start >= 0) || !(end - start >= MIN_CLIP) || end - start > MAX_CLIP || (video.length && start >= video.length)) {
      return res.status(400).json({ error: `A clip is between ${MIN_CLIP} seconds and ${MAX_CLIP / 60} minutes long` });
    }
    if ((await listClips()).filter((c) => c.state === 'wanted').length >= 30) return res.status(409).json({ error: 'Thirty clips are already waiting to be made' });
    await askClip({ guid: video.guid, title, start, end, fit: FITS.includes(body.fit) ? body.fit : 'centre', captions: body.captions !== false }, staff.email);
    await audit(staff.email, 'clip.ask', `${video.title}: ${title}`);
    return res.json({ ok: true });
  });
}

export default withMonitorApi(handler);
