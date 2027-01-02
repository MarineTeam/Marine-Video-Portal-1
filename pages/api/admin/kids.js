// Which videos are suitable for children.
//
//   GET -> { on, canChange, videos: [guid] }
//   POST { on }                     owners only
//   POST { videoIds, suitable }
import { allVideos, audit, requireStaffCtx } from '../../../lib/portal';
import { familySettings, markSuitable, setFamily, suitableVideos } from '../../../lib/features/family';
import { allowMethods, attempt } from '../../../lib/features/http';
import { cleanGuids } from '../../../lib/features/util';
import { withMonitorApi } from '../../../lib/monitor';

async function handler(req, res) {
  const staff = await requireStaffCtx(req, res, 'videosManage', { unscoped: true });
  if (!staff) return;
  if (!allowMethods(req, res, ['GET', 'POST'])) return;
  await attempt(res, 'Could not update the videos for children', async () => {
    if (req.method === 'GET') {
      const [{ on }, videos] = await Promise.all([familySettings(), suitableVideos()]);
      return res.json({ on, canChange: staff.owner, videos: [...videos] });
    }
    if (typeof req.body?.on === 'boolean') {
      if (!staff.owner) return res.status(403).json({ error: 'Only an owner can turn this on or off' });
      await setFamily(req.body.on);
      await audit(staff.email, 'kids.setting', req.body.on ? 'on' : 'off');
      return res.json({ ok: true });
    }
    const known = new Set((await allVideos()).map((v) => v.guid));
    const guids = cleanGuids(req.body?.videoIds).filter((guid) => known.has(guid));
    if (!guids.length || typeof req.body.suitable !== 'boolean') return res.status(400).json({ error: 'Choose a video' });
    await markSuitable(guids, req.body.suitable);
    await audit(staff.email, req.body.suitable ? 'kids.allow' : 'kids.remove', `${guids.length} video(s)`);
    return res.json({ ok: true });
  });
}

export default withMonitorApi(handler);
