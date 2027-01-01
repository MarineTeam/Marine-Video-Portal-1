// Comments across every video, for moderators.
//
//   GET                    -> { reported, recent, total }
//   POST { video, id }     -> { ok } clears the reports on a comment
//   DELETE ?video=...&id=... -> { ok } removes the comment
//
// Group-scoped moderators see only comments on videos their groups may watch,
// and never a commenter's address. Anyone else sees addresses only if they can
// already read the viewer list.
import { allVideos, anyVideo, audit, requireStaffCtx } from '../../../lib/portal';
import { deleteComment, getComment } from '../../../lib/commentsStore';
import { allowMethods, attempt, text } from '../../../lib/features/http';
import { clearReport, commentsForStaff } from '../../../lib/features/commentReports';
import { withMonitorApi } from '../../../lib/monitor';

export const config = { maxDuration: 60 };

async function handler(req, res) {
  const staff = await requireStaffCtx(req, res, 'commentsManage');
  if (!staff) return;
  if (!allowMethods(req, res, ['GET', 'POST', 'DELETE'])) return;
  await attempt(res, 'Could not load the comments', async () => {
    if (req.method === 'GET') {
      const [{ reported, recent, total }, videos] = await Promise.all([
        commentsForStaff(staff.scoped ? Infinity : 100),
        allVideos(),
      ]);
      const byGuid = new Map(videos.map((v) => [v.guid, v]));
      const showEmails = staff.can('viewersRead') && !staff.scoped;
      const view = (list) =>
        list
          .filter((c) => !staff.scoped || (byGuid.has(c.guid) && staff.videoAllowed(byGuid.get(c.guid))))
          .map((c) => ({
            video: c.guid,
            title: byGuid.get(c.guid)?.title || null,
            id: c.id,
            name: c.name,
            text: c.text,
            at: c.at,
            reports: c.reports,
            ...(showEmails ? { email: c.email } : {}),
          }));
      const shown = view(recent).slice(0, 100);
      return res.json({ reported: view(reported), recent: shown, total: staff.scoped ? shown.length : total });
    }

    const source = req.method === 'POST' ? req.body : req.query;
    const guid = text(source?.video);
    const comment = await getComment(guid, text(source?.id));
    if (!comment) return res.status(404).json({ error: 'Not found' });
    if (staff.scoped) {
      const video = await anyVideo(guid);
      if (!video || !staff.videoAllowed(video)) return res.status(404).json({ error: 'Not found' });
    }
    if (req.method === 'DELETE') {
      await deleteComment(guid, comment.id);
      await audit(staff.email, 'comment.delete', `${guid}: a comment by ${comment.name}`);
    }
    await clearReport(guid, comment.id);
    return res.json({ ok: true });
  });
}

export default withMonitorApi(handler);
