// Which videos are published, and to whom.
//
//   GET -> { on, waiting, limited, hidden, published }
//   POST { on }                           new videos start hidden, or not
//   POST { video, groups: [], tell }      publish; no groups means everyone
//   POST { video, hide: true }            take it back
//
// Needs the capability to manage videos, library-wide.
import { allVideos, anyVideo, audit, listGroups, loadReview, requireStaffCtx } from '../../../lib/portal';
import { allowMethods, attempt, text } from '../../../lib/features/http';
import { announcePublished, hide, publish, setReview } from '../../../lib/features/review';
import { isOn, isWaiting } from '../../../lib/features/reviewRules';
import { cleanGroupIds } from '../../../lib/features/util';
import { withMonitorApi } from '../../../lib/monitor';

export const config = { maxDuration: 60 };

async function handler(req, res) {
  const staff = await requireStaffCtx(req, res, 'videosManage', { unscoped: true });
  if (!staff) return;
  if (!allowMethods(req, res, ['GET', 'POST'])) return;
  await attempt(res, 'Could not change what is published', async () => {
    if (req.method === 'GET') {
      const [review, videos, groups] = await Promise.all([loadReview(), allVideos(), listGroups()]);
      if (review.unreadable) throw new Error('unreadable');
      const names = new Map(groups.map((g) => [g.id, g.name]));
      const row = (v) => ({ guid: v.guid, title: v.title, thumbnail: v.thumbnail, uploaded: v.dateUploaded });
      return res.json({
        on: isOn(review),
        groups: groups.map((g) => ({ id: g.id, name: g.name, size: g.members.length })),
        waiting: videos.filter((v) => isWaiting(review, v)).map(row),
        limited: videos
          .filter((v) => review.entries[v.guid]?.state === 'groups')
          .map((v) => ({ ...row(v), groups: review.entries[v.guid].groups.map((id) => names.get(id) || 'a group that no longer exists') })),
        others: videos
          .filter((v) => !isWaiting(review, v) && review.entries[v.guid]?.state !== 'groups')
          .map((v) => ({ guid: v.guid, title: v.title })),
      });
    }
    if (typeof req.body?.on === 'boolean') {
      await setReview(req.body.on);
      await audit(staff.email, 'publishing.setting', req.body.on ? 'new videos start hidden' : 'new videos are published');
      return res.json({ ok: true });
    }
    const video = await anyVideo(text(req.body?.video));
    if (!video) return res.status(404).json({ error: 'That video no longer exists' });
    if (req.body.hide === true) {
      await hide(video.guid, staff.email);
      await audit(staff.email, 'publishing.hide', video.title);
      return res.json({ ok: true });
    }
    if (!Array.isArray(req.body.groups)) return res.status(400).json({ error: 'Choose who can see it' });
    const groups = cleanGroupIds(req.body.groups);
    const known = new Set((await listGroups()).map((g) => g.id));
    // Dropping an unknown group could turn "one group" into "everyone".
    if (groups.length !== req.body.groups.length || !groups.every((id) => known.has(id))) {
      return res.status(400).json({ error: 'One of those groups no longer exists' });
    }
    await publish(video.guid, groups, staff.email);
    await audit(staff.email, 'publishing.publish', `${video.title} (${groups.length ? `${groups.length} groups` : 'everyone'})`);
    // Published either way: a notification that fails does not undo it.
    const told = req.body.tell === true ? await announcePublished(video).catch(() => 0) : 0;
    return res.json({ ok: true, told });
  });
}

export default withMonitorApi(handler);
