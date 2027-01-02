// Giving, and what the caller themself has given (lib/features/giving.js).
//
//   GET              -> { on, currency, amounts, funds, name, given, monthly }
//   GET ?year=2026   -> { year, name, address, line, person, gifts, totals }
//   POST { amount, fund, monthly } -> { url }    Stripe's page to pay on
//   POST { manage: true }          -> { url }    Stripe's page to change or stop
import { allowHourly, requireViewerCtx, sessionDisplayName } from '../../lib/portal';
import { giftsIn, givingReady, givingSettings, hasGiven, manageUrl, monthlyGifts, startGift } from '../../lib/features/giving';
import { allowMethods, attempt, text } from '../../lib/features/http';
import { withMonitorApi } from '../../lib/monitor';

async function handler(req, res) {
  const ctx = await requireViewerCtx(req, res);
  if (!ctx) return;
  if (!allowMethods(req, res, ['GET', 'POST'])) return;
  res.setHeader('Cache-Control', 'private, no-store');
  await attempt(res, 'Could not reach Stripe. Nothing was taken.', async () => {
    const settings = await givingSettings();
    const given = givingReady() && (await hasGiven(ctx.email));
    // Turning it off must not keep anyone from a statement, or from stopping.
    if (!givingReady() || (!settings.on && !given)) {
      return req.method === 'GET' ? res.json({ on: false }) : res.status(404).json({ error: 'Not found' });
    }
    if (!(await allowHourly('giving', ctx.email, 60))) return res.status(429).json({ error: 'That is a lot at once. Try again later.' });
    if (req.method === 'GET' && req.query.year !== undefined) {
      const year = Number(text(req.query.year));
      if (!Number.isInteger(year) || year < 2000 || year > 2200) return res.status(400).json({ error: 'Which year?' });
      const person = await sessionDisplayName(req, res, ctx.email);
      return res.json({ year, name: settings.name, address: settings.address, line: settings.line, person, email: ctx.email, ...(await giftsIn(ctx.email, year, settings)) });
    }
    if (req.method === 'GET') {
      const { on, currency, amounts, funds, name } = settings;
      return res.json({ on, currency, amounts, funds, name, given, monthly: given ? await monthlyGifts(ctx.email) : [] });
    }
    if (req.body?.manage === true) {
      const url = given ? await manageUrl(ctx.email) : null;
      return url ? res.json({ url }) : res.status(404).json({ error: 'You have no gifts here to change' });
    }
    if (!settings.on) return res.status(404).json({ error: 'Not found' });
    const person = { email: ctx.email, name: await sessionDisplayName(req, res, ctx.email) };
    const { url, error } = await startGift(person, { amount: req.body?.amount, fund: text(req.body?.fund), monthly: req.body?.monthly === true }, settings);
    return url ? res.json({ url }) : res.status(400).json({ error });
  });
}

export default withMonitorApi(handler);
