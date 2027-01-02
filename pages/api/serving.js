// Where the caller is down to serve.
//
//   GET -> { mine, open }
//   POST { event, role, answer: 'yes' | 'no' }
//   POST { event, role, swap: true | false }   offer one's place, or keep it after all
//   POST { event, role, take: true }           take a place somebody offered
//
// `open` holds offered places in the roles the caller has served in.
import { ctxForEmail, requireViewerCtx, sessionDisplayName } from '../../lib/portal';
import { allowMethods, attempt, text } from '../../lib/features/http';
import { namesOf, rememberName } from '../../lib/features/groupSpaces';
import { tellAbout } from '../../lib/features/liveFollow';
import { respond, rotasAhead, servesAs, takePlace } from '../../lib/features/rota';
import { withMonitorApi } from '../../lib/monitor';

const about = (event) => ({ id: event.id, title: event.title, startsAt: event.startsAt, endsAt: event.endsAt, location: event.location });

// Whoever put them down for it, if they still have an account here.
async function tellAsker(email, event, subject, line) {
  if (!email || !(await ctxForEmail(email).catch(() => null))) return;
  await tellAbout(email, event, { subject, line, path: '/admin' }).catch(() => {});
}

async function handler(req, res) {
  const ctx = await requireViewerCtx(req, res);
  if (!ctx) return;
  if (!allowMethods(req, res, ['GET', 'POST'])) return;
  await attempt(res, 'Could not load where you are serving', async () => {
    const rotas = await rotasAhead();
    if (req.method === 'GET') {
      const onOne = rotas.some((r) => r.people.some((p) => p.email === ctx.email));
      // The others in a role are shown by the name they go by here.
      if (onOne) await rememberName(ctx.email, await sessionDisplayName(req, res, ctx.email));
      const names = await namesOf([...new Set(rotas.flatMap((r) => r.people.map((p) => p.email)))]);
      const mine = rotas.flatMap(({ event, roles, people }) =>
        people
          .filter((p) => p.email === ctx.email)
          .map((p) => ({
            event: about(event),
            role: { id: p.roleId, name: roles.find((r) => r.id === p.roleId)?.name || '' },
            state: p.state,
            swap: p.swap,
            with: people.filter((o) => o.roleId === p.roleId && o.email !== ctx.email && o.state === 'yes' && names[o.email]).map((o) => names[o.email]),
          }))
      );
      const offers = rotas.flatMap(({ event, roles, people }) =>
        roles
          .filter((role) => people.some((p) => p.roleId === role.id && p.swap && p.state === 'yes' && p.email !== ctx.email))
          .filter((role) => !people.some((p) => p.roleId === role.id && p.email === ctx.email && p.state !== 'no'))
          .map((role) => ({ event: about(event), role: { id: role.id, name: role.name } }))
      );
      const as = offers.length ? await servesAs(ctx.email) : new Set();
      return res.json({ mine, open: offers.filter((o) => as.has(o.role.name.toLowerCase())) });
    }

    const rota = rotas.find((r) => r.event.id === text(req.body?.event));
    const role = rota?.roles.find((r) => r.id === text(req.body.role));
    if (!role) return res.status(404).json({ error: 'Not found' });
    const { event } = rota;
    if (req.body.take === true) {
      if (!(await servesAs(ctx.email)).has(role.name.toLowerCase())) return res.status(403).json({ error: 'That role is not one of yours' });
      const taken = await takePlace(event, role.id, ctx.email);
      if (!taken) return res.status(409).json({ error: 'Somebody else has taken it' });
      await tellAsker(taken.by, event, 'A place changed hands', `Role: ${role.name}`);
      if (await ctxForEmail(taken.email)) {
        await tellAbout(taken.email, event, { subject: 'Your place was taken', line: 'Somebody is serving in your place. You are free that day.', path: '/serving' }).catch(() => {});
      }
      return res.json({ ok: true });
    }
    const patch = ['yes', 'no'].includes(req.body.answer)
      ? { state: req.body.answer, swap: false }
      : typeof req.body.swap === 'boolean'
        ? { swap: req.body.swap }
        : null;
    if (!patch) return res.status(400).json({ error: 'Say yes or no' });
    const before = rota.people.find((p) => p.roleId === role.id && p.email === ctx.email);
    if (before && 'swap' in patch && !patch.state && before.state !== 'yes') return res.status(400).json({ error: 'Say yes first' });
    if (!(await respond(event, role.id, ctx.email, patch))) return res.status(404).json({ error: 'Not found' });
    if (patch.state === 'no' && before.state !== 'no') await tellAsker(before.by, event, 'Somebody cannot serve', `Role: ${role.name}`);
    return res.json({ ok: true });
  });
}

export default withMonitorApi(handler);
