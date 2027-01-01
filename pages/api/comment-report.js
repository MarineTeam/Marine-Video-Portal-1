// Tells staff about a comment.
//
//   POST { video, id } -> { ok }
//
// The comment stays up: a report is a message to a moderator, not a vote that
// can hide what someone said.
import { allowHourly, requireViewerCtx, visibleVideo } from '../../lib/portal';
import { getComment } from '../../lib/commentsStore';
import { allowMethods, attempt, text } from '../../lib/features/http';
import { notifyReport } from '../../lib/features/commentNotify';
import { reportComment } from '../../lib/features/commentReports';
import { withMonitorApi } from '../../lib/monitor';

async function handler(req, res) {
  const ctx = await requireViewerCtx(req, res);
  if (!ctx) return;
  if (!allowMethods(req, res, ['POST'])) return;
  if (!(await allowHourly('comment-report', ctx.email, 20))) {
    return res.status(429).json({ error: 'Too many reports — try again later' });
  }
  await attempt(res, 'Could not send the report', async () => {
    const video = await visibleVideo(ctx, text(req.body?.video));
    const comment = video ? await getComment(video.guid, text(req.body?.id)) : null;
    if (!comment) return res.status(404).json({ error: 'Not found' });
    const first = await reportComment(video.guid, comment.id, ctx.email);
    if (first) await notifyReport({ video, comment, reporterEmail: ctx.email });
    return res.json({ ok: true });
  });
}

export default withMonitorApi(handler);
