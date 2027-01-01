import { getSession } from '../../lib/auth0';
import { redis, k } from '../../lib/redis';
import { getAccess } from '../../lib/roles';
import { isScoped } from '../../lib/staffScopeRules';
import { isVerified } from '../../lib/verification';
import { resolveAccess, canSeeVideo } from '../../lib/groups';
import { getSchedule, isVisibleFor } from '../../lib/schedule';
import { isGeoAllowed } from '../../lib/geo';
import { allowWriting, callerId } from '../../lib/ratelimit';
import { getVideoById } from '../../lib/bunny';
import { logAudit } from '../../lib/audit';
import { cleanCommentText, commentView, displayName } from '../../lib/comments';
import { addComment, deleteComment, getComment, listComments } from '../../lib/commentsStore';
import { notifyComment } from '../../lib/features/commentNotify';
import { clearReport } from '../../lib/features/commentReports';
import { withMonitorApi } from '../../lib/monitor';

// Comments under a video.
//
//   GET    ?videoId=...             -> { comments: [...] }, oldest first
//   POST   { videoId, text, parentId? } -> { comment } — added as the caller, as a
//                                      reply when parentId names a comment
//   DELETE ?videoId=...&id=...      -> removes one comment
//
// GATED LIKE WATCHING — the same checks, in the same order, as
// pages/watch/video/[id].js: approved viewer or staff, region, verified email
// (when enforced), the video must exist, group grants (canSeeVideo), and —
// for reading and writing, staff exempt — the publish window. Every refusal
// after sign-in is the same 404, so the route cannot probe which ids exist.
// Deleting your own comment skips only the window: a viewer can always take
// back what they said.
//
// IDENTITY COMES FROM THE SESSION. No request field names a person; "is this
// mine?" is decided by the stored email. Other viewers see a display name only
// (lib/comments.js); the email is shown solely to staff who can manage the
// viewer list (viewers:manage). Deleting someone else's comment needs
// comments:manage (admins and managers) and is audited. Decision 19 in the
// architecture contract.
async function handler(req, res) {
  if (!['GET', 'POST', 'DELETE'].includes(req.method)) {
    res.setHeader('Allow', 'GET, POST, DELETE');
    return res.status(405).json({ error: 'Method not allowed' });
  }

  const session = await getSession(req, res);
  if (!session?.user?.email) return res.status(401).json({ error: 'Not signed in' });
  const email = session.user.email.toLowerCase();

  const [approved, who] = await Promise.all([redis.sismember(k('approved_viewers'), email), getAccess(email)]);
  const caps = who.capabilities;
  const staff = who.staff;
  if (!approved && !staff) return res.status(403).json({ error: 'Not approved' });
  if (!(await isGeoAllowed(req, email, staff))) {
    return res.status(403).json({ error: 'Not available in your region' });
  }
  if (!(await isVerified(session, { staff }))) {
    return res.status(403).json({ error: 'Please verify your email address' });
  }

  // typeof, not coercion: a repeated parameter arrives as an array.
  const raw = req.method === 'POST' ? req.body?.videoId : req.query.videoId;
  if (typeof raw !== 'string' || !raw.trim()) return res.status(400).json({ error: 'videoId required' });

  let video;
  try {
    video = await getVideoById(raw.trim());
  } catch {
    // An id that is not a guid, or bunny refusing: either way, not found.
    return res.status(404).json({ error: 'Not found' });
  }
  if (!video?.guid) return res.status(404).json({ error: 'Not found' });
  const access = await resolveAccess(email, { staff });
  if (!canSeeVideo(access, video)) return res.status(404).json({ error: 'Not found' });

  const canModerate = caps.includes('comments:manage');
  // Not for group-scoped staff: a video in their scope can be watched — and
  // commented on — by people outside their groups, whose addresses are not
  // theirs to see.
  const viewOptions = { email, canModerate, canSeeEmails: caps.includes('viewers:manage') && !isScoped(who) };
  const inWindow = async () => staff || isVisibleFor(await getSchedule(video.guid), access.groupIds);

  if (req.method === 'GET') {
    if (!(await inWindow())) return res.status(404).json({ error: 'Not found' });
    try {
      const comments = await listComments(video.guid);
      return res.json({ comments: comments.map((c) => commentView(c, viewOptions)) });
    } catch (e) {
      console.error('Could not read comments:', e);
      return res.status(502).json({ error: 'Could not load comments' });
    }
  }

  // Text other viewers will read: the writing limiter (30 an hour), not the
  // flood guard the other viewer routes use (lib/ratelimit.js).
  if (!(await allowWriting(callerId(req, session, 'comment')))) {
    return res.status(429).json({ error: 'Too many comments — try again later' });
  }

  if (req.method === 'POST') {
    if (!(await inWindow())) return res.status(404).json({ error: 'Not found' });
    const cleaned = cleanCommentText(req.body?.text);
    if (!cleaned.ok) return res.status(400).json({ error: cleaned.error });

    // A reply to a reply joins the same thread, so nesting stays one level.
    let parent = null;
    if (req.body?.parentId !== undefined) {
      try {
        parent = await getComment(video.guid, req.body.parentId);
      } catch {
        return res.status(502).json({ error: 'Could not save your comment' });
      }
      if (!parent) return res.status(404).json({ error: 'That comment is no longer there' });
    }

    try {
      const result = await addComment(video.guid, {
        email,
        name: displayName(session.user.name, email),
        text: cleaned.text,
        parentId: parent ? parent.parentId || parent.id : null,
      });
      if (!result.ok) return res.status(409).json({ error: 'This video has reached its comment limit' });
      await notifyComment({ video, comment: result.comment, parent });
      return res.json({ comment: commentView(result.comment, viewOptions) });
    } catch (e) {
      console.error('Could not save a comment:', e);
      return res.status(502).json({ error: 'Could not save your comment' });
    }
  }

  // DELETE
  const id = typeof req.query.id === 'string' ? req.query.id.trim() : '';
  let comment;
  try {
    comment = await getComment(video.guid, id);
  } catch (e) {
    console.error('Could not read a comment:', e);
    return res.status(502).json({ error: 'Could not delete the comment' });
  }
  if (!comment) return res.status(404).json({ error: 'Not found' });
  const mine = comment.email === email;
  if (!mine && !canModerate) {
    return res.status(403).json({ error: 'You can only delete your own comments' });
  }
  try {
    await deleteComment(video.guid, comment.id);
    await clearReport(video.guid, comment.id).catch(() => {});
  } catch (e) {
    console.error('Could not delete a comment:', e);
    return res.status(502).json({ error: 'Could not delete the comment' });
  }
  if (!mine) await logAudit(email, 'comment.delete', `${video.guid}: a comment by ${comment.name}`);
  return res.json({ ok: true });
}

export default withMonitorApi(handler);
