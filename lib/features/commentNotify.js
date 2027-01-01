// Push notifications about comments. Best-effort: a comment is posted whether
// or not anyone could be told.
//
//   a reply    -> the person replied to
//   any other  -> staff who can moderate comments on that video
//   a report   -> the same staff
//
// Access is decided again for every recipient. Someone who can no longer watch
// the video is not sent what was said about it. Only devices that turned
// notifications on receive anything, and the text never carries an address.
import { ctxForEmail, moderatorEmails, sendPush, staffCtxForEmail, visibleVideo, watchHref } from '../portal';
import { inBatches } from './util';

const brief = (text) => (text.length > 120 ? `${text.slice(0, 119).trimEnd()}…` : text);

async function tell(emails, message) {
  const unique = [...new Set(emails.filter(Boolean))];
  if (unique.length) await sendPush(unique, message);
}

async function moderatorsOf(video) {
  const emails = await moderatorEmails();
  const allowed = await inBatches(emails, 5, async (email) => {
    const staff = await staffCtxForEmail(email);
    return staff.can('commentsManage') && staff.videoAllowed(video);
  });
  return emails.filter((_, i) => allowed[i].value === true);
}

export async function notifyComment({ video, comment, parent }) {
  try {
    const replyTo = parent && parent.email !== comment.email ? parent.email : null;
    if (replyTo) {
      const ctx = await ctxForEmail(replyTo);
      if (ctx && (await visibleVideo(ctx, video.guid))) {
        await tell([replyTo], {
          title: `${comment.name} replied to you`,
          body: brief(comment.text),
          url: watchHref(video.guid),
        });
      }
    }
    const staff = (await moderatorsOf(video)).filter((email) => email !== comment.email && email !== replyTo);
    await tell(staff, {
      title: `New comment on ${video.title || 'a video'}`,
      body: `${comment.name}: ${brief(comment.text)}`,
      url: watchHref(video.guid),
    });
  } catch (err) {
    console.error('Could not send a comment notification:', err);
  }
}

export async function notifyReport({ video, comment, reporterEmail }) {
  try {
    const staff = (await moderatorsOf(video)).filter((email) => email !== reporterEmail);
    await tell(staff, {
      title: 'A comment was reported',
      body: `On ${video.title || 'a video'}: ${brief(comment.text)}`,
      url: '/admin',
    });
  } catch (err) {
    console.error('Could not send a report notification:', err);
  }
}
