// Asking the library a question (lib/features/ask.js).
//
//   POST { question } -> { found, answer, sources: [{ guid, title, at, text, lang }] }
//
// Does not exist until ANTHROPIC_API_KEY is set. Only videos the caller may
// watch are looked in, and the question is not kept.
import { allowHourly, requireViewerCtx } from '../../lib/portal';
import { aiOn, takeFromToday } from '../../lib/features/ai';
import { askLibrary, MAX_QUESTION } from '../../lib/features/ask';
import { allowMethods, attempt } from '../../lib/features/http';
import { cleanLine } from '../../lib/features/util';
import { withMonitorApi } from '../../lib/monitor';

export const config = { maxDuration: 60 };

async function handler(req, res) {
  const ctx = await requireViewerCtx(req, res);
  if (!ctx) return;
  if (!aiOn()) return res.status(404).json({ error: 'Not found' });
  if (!allowMethods(req, res, ['POST'])) return;
  await attempt(res, 'Could not answer that', async () => {
    const question = cleanLine(req.body?.question, MAX_QUESTION);
    if (question.length < 3) return res.status(400).json({ error: 'Type a question' });
    if (!(await allowHourly('ask', ctx.email, 10))) {
      return res.status(429).json({ error: 'You have asked a lot this hour. Try again later.' });
    }
    if (!(await takeFromToday())) {
      return res.status(429).json({ error: 'The portal has answered all it can today. Try again tomorrow.' });
    }
    const { ok, error, ...answer } = await askLibrary(ctx, question);
    return ok ? res.json(answer) : res.status(502).json({ error });
  });
}

export default withMonitorApi(handler);
