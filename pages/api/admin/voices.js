// Having a translation spoken (lib/features/mediaJobs.js).
//
//   GET                         -> { ready, job }
//   GET ?video=...              -> { ready, job, languages }
//   POST { video, lang, ask: 'low' | 'high' }     a deeper or a higher voice
//   POST { video, lang, publish: true | false }   DELETE ?video=&lang=
import { anyVideo, audit, requireStaffCtx } from '../../../lib/portal';
import { CAPTION_LANGUAGES } from '../../../lib/features/captionWork';
import { allowMethods, attempt, text } from '../../../lib/features/http';
import { askVoice, dropVoice, lastRun, mediaReady, publishVoice, voicesFor } from '../../../lib/features/mediaJobs';
import { withMonitorApi } from '../../../lib/monitor';

async function handler(req, res) {
  const staff = await requireStaffCtx(req, res, 'videosManage');
  if (!staff) return;
  if (!allowMethods(req, res, ['GET', 'POST', 'DELETE'])) return;
  await attempt(res, 'Could not update the spoken translations', async () => {
    const from = req.method === 'POST' ? req.body || {} : req.query;
    if (req.method === 'GET' && !from.video) return res.json({ ready: mediaReady(), job: await lastRun() });
    const video = await anyVideo(text(from.video));
    if (!video || !staff.videoAllowed(video)) return res.status(404).json({ error: 'Not found' });
    if (req.method === 'GET') {
      const languages = (await voicesFor(video.guid)).map((l) => ({ ...l, name: CAPTION_LANGUAGES[l.lang] || l.lang }));
      return res.json({ ready: mediaReady(), job: await lastRun(), languages });
    }
    const lang = text(from.lang);
    if (req.method === 'DELETE') {
      await dropVoice(video.guid, lang);
      await audit(staff.email, 'voice.delete', `${video.title}: ${lang}`);
      return res.json({ ok: true });
    }
    if (!mediaReady()) return res.status(409).json({ error: 'Spoken translations are not set up yet' });
    if (typeof from.publish === 'boolean') {
      if (!(await publishVoice(video.guid, lang, from.publish))) return res.status(409).json({ error: 'It has not been made yet' });
      await audit(staff.email, from.publish ? 'voice.publish' : 'voice.withdraw', `${video.title}: ${lang}`);
      return res.json({ ok: true });
    }
    if (!(await askVoice(video.guid, lang, text(from.ask), staff.email))) {
      return res.status(400).json({ error: 'There is no published translation in that language' });
    }
    await audit(staff.email, 'voice.ask', `${video.title}: ${lang}`);
    return res.json({ ok: true });
  });
}

export default withMonitorApi(handler);
