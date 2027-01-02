// A parent's side of children's mode (lib/features/family.js).
//
//   GET -> { on, ready, hasPin, profiles, colours }
//   POST { profiles: [{ id?, name, colour }] }
//   POST { pin }               the number that leaves children's mode
//   POST { start: profile }    hands this browser to that child
import { currentSession, requireViewerCtx } from '../../lib/portal';
import { COLOURS, familyOf, familySettings, isPin, isProfile, savePin, saveProfiles } from '../../lib/features/family';
import { allowMethods, attempt, text } from '../../lib/features/http';
import { startKid } from '../../lib/features/kidMode';
import { withMonitorApi } from '../../lib/monitor';

async function handler(req, res) {
  const ctx = await requireViewerCtx(req, res);
  if (!ctx) return;
  if (!allowMethods(req, res, ['GET', 'POST'])) return;
  await attempt(res, 'Could not update your family', async () => {
    const { on, ready } = await familySettings();
    if (!on) return req.method === 'GET' ? res.json({ on }) : res.status(404).json({ error: 'Not found' });
    const family = await familyOf(ctx.email);
    if (req.method === 'GET') return res.json({ on, ready, hasPin: Boolean(family.pin), profiles: family.profiles, colours: COLOURS });
    const { profiles, pin, start } = req.body || {};
    if (profiles !== undefined) {
      const saved = await saveProfiles(ctx.email, profiles);
      return saved.ok ? res.json({ ok: true }) : res.status(400).json({ error: saved.error });
    }
    if (pin !== undefined) {
      if (!isPin(pin)) return res.status(400).json({ error: 'Choose 4 to 8 digits' });
      await savePin(ctx.email, pin);
      return res.json({ ok: true });
    }
    const profile = isProfile(family, text(start));
    if (!profile) return res.status(404).json({ error: 'Not found' });
    if (!family.pin) return res.status(409).json({ error: 'Choose a number first: it is how you get back' });
    if (!ready) return res.status(409).json({ error: 'This has only just been turned on. Try again in a minute.' });
    if (!(await startKid(await currentSession(req, res), profile.id))) return res.status(409).json({ error: 'Sign out and in again, then try once more' });
    return res.json({ ok: true });
  });
}

export default withMonitorApi(handler);
