// Setting up giving. Owners only: it decides where money is asked for.
//
//   GET -> { ready, test, settings, currencies }     POST { settings } -> { ok }
//
// No gift and no giver is shown here.
import { audit, requireStaffCtx } from '../../../lib/portal';
import { cleanGiving, CURRENCIES, givingReady, givingSettings } from '../../../lib/features/giving';
import { allowMethods, attempt } from '../../../lib/features/http';
import { saveSettings } from '../../../lib/features/settings';
import { withMonitorApi } from '../../../lib/monitor';

async function handler(req, res) {
  const staff = await requireStaffCtx(req, res, 'owner');
  if (!staff) return;
  if (!allowMethods(req, res, ['GET', 'POST'])) return;
  await attempt(res, 'Could not save how giving is set up', async () => {
    if (req.method === 'GET') {
      const test = /^(sk|rk)_test_/.test((process.env.STRIPE_SECRET_KEY || '').trim());
      return res.json({ ready: givingReady(), test, settings: await givingSettings(), currencies: CURRENCIES });
    }
    const settings = cleanGiving(req.body?.settings);
    if (settings.on && !givingReady()) return res.status(409).json({ error: 'Set up Stripe first. The README says how.' });
    if (settings.on && !settings.name) return res.status(400).json({ error: 'Say who the money goes to' });
    await saveSettings('giving', settings);
    await audit(staff.email, 'giving.setting', settings.on ? 'on' : 'off');
    return res.json({ ok: true });
  });
}

export default withMonitorApi(handler);
