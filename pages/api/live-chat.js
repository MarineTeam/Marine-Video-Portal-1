// The chat beside a live event.
//
//   GET ?event=...                  -> { messages: [{ id, name, text, at, canDelete }] }
//   POST { event, text }            -> { message }
//   DELETE ?event=...&id=...        one's own, or any for a comment moderator
//
// Exists only for events with chat turned on, for the people the event is for,
// while it is open.
import { allowHourly, audit, requireViewerCtx, sessionDisplayName, staffCtxForEmail } from '../../lib/portal';
import { allowMethods, attempt, text } from '../../lib/features/http';
import { chatOpen, isFor } from '../../lib/features/live';
import { chatIn, say, unsay } from '../../lib/features/liveExtras';
import { getEvent } from '../../lib/features/liveStore';
import { withMonitorApi } from '../../lib/monitor';

async function moderates(ctx) {
  if (!ctx.staff) return false;
  const staff = await staffCtxForEmail(ctx.email);
  return !staff.scoped && staff.can('commentsManage');
}

async function handler(req, res) {
  const ctx = await requireViewerCtx(req, res);
  if (!ctx) return;
  if (!allowMethods(req, res, ['GET', 'POST', 'DELETE'])) return;
  await attempt(res, 'Could not load the chat', async () => {
    const event = await getEvent(text(req.method === 'POST' ? req.body?.event : req.query.event));
    if (!event || !event.chat || !isFor(event, ctx) || !chatOpen(event)) {
      return res.status(404).json({ error: 'Not found' });
    }
    if (req.method === 'POST') {
      if (!(await allowHourly('livechat', ctx.email, 120))) {
        return res.status(429).json({ error: 'That is a lot of messages. Wait a little and go again.' });
      }
      const name = await sessionDisplayName(req, res, ctx.email);
      const message = await say(event.id, { email: ctx.email, name, text: req.body.text });
      if (!message) return res.status(400).json({ error: 'Write something first' });
      return res.json({ message: { id: message.id, name, text: message.text, at: message.at, canDelete: true } });
    }
    const [messages, moderator] = await Promise.all([chatIn(event.id), moderates(ctx)]);
    if (req.method === 'GET') {
      return res.json({
        messages: messages.map(({ message: m }) => ({
          id: m.id,
          name: m.name,
          text: m.text,
          at: m.at,
          canDelete: moderator || m.email === ctx.email,
        })),
      });
    }
    const id = text(req.query.id);
    const found = messages.find(({ message }) => message.id === id)?.message;
    if (!found || (!moderator && found.email !== ctx.email)) return res.status(404).json({ error: 'Not found' });
    await unsay(event.id, id);
    if (found.email !== ctx.email) await audit(ctx.email, 'live.chat.delete', `${event.title}: ${found.name}`);
    return res.json({ ok: true });
  });
}

export default withMonitorApi(handler);
