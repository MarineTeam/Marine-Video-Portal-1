// The language the caller reads the portal in. Used for their emails too.
//
//   GET -> { language } or null when never chosen      POST { language } -> { language }
import { requireViewerCtx } from '../../lib/portal';
import { allowMethods, attempt } from '../../lib/features/http';
import { languageOf, setLanguage } from '../../lib/features/languageStore';
import { isLanguage } from '../../lib/features/translate';
import { withMonitorApi } from '../../lib/monitor';

async function handler(req, res) {
  const ctx = await requireViewerCtx(req, res);
  if (!ctx) return;
  if (!allowMethods(req, res, ['GET', 'POST'])) return;
  await attempt(res, 'Could not save that', async () => {
    if (req.method === 'GET') return res.json({ language: await languageOf(ctx.email) });
    const language = req.body?.language;
    if (!isLanguage(language)) return res.status(400).json({ error: 'That language is not available' });
    await setLanguage(ctx.email, language);
    return res.json({ language });
  });
}

export default withMonitorApi(handler);
