// The owner's other portals beside this one (lib/features/peers.js).
//
//   GET                                -> { portals: [{ id, name, ok, error, same }] }
//   GET ?show=videos|people|activity   -> { portals: [{ id, name, ok, error, ... }] }
//   POST { copy: [guid], from, to: [id] }  -> { results }
//   POST { add: [email], to: [id] }        -> { results }
//   POST { remove: email, to: [id] }       -> { results }
//
// Owners only. Each portal checks again that the same person is an owner there.
import { requireStaffCtx, siteName } from '../../../lib/portal';
import { allowMethods, attempt, text } from '../../../lib/features/http';
import { askPortal, peerPortals, peersOn } from '../../../lib/features/peers';
import { inBatches } from '../../../lib/features/util';
import { libraryMark } from '../../../lib/features/videoService';
import { withMonitorApi } from '../../../lib/monitor';

export const config = { maxDuration: 60 };
const SHOWS = ['videos', 'people', 'activity'];
const MAX_COPY = 10;
const strings = (list, most) => [...new Set((Array.isArray(list) ? list : []).filter((v) => typeof v === 'string' && v))].slice(0, most);

async function handler(req, res) {
  const staff = await requireStaffCtx(req, res, 'owner');
  if (!staff) return;
  if (!allowMethods(req, res, ['GET', 'POST'])) return;
  await attempt(res, 'Could not reach the portals', async () => {
    const all = [{ id: 'here', name: `${(await siteName()) || 'This portal'} (this one)` }, ...peerPortals().map(({ id, name }) => ({ id, name }))];
    if (req.method === 'GET') {
      if (!peersOn()) return res.json({ portals: [], off: true });
      const show = text(req.query.show);
      const action = SHOWS.includes(show) ? show : 'hello';
      const answers = await Promise.all(all.map((p) => askPortal(p.id, action, {}, staff.email)));
      return res.json({
        portals: all.map((p, i) => ({ ...p, ...answers[i], name: p.name, ...(answers[i].mark ? { same: answers[i].mark === libraryMark() } : {}) })),
      });
    }

    const body = req.body || {};
    const to = strings(body.to, 20).filter((id) => all.some((p) => p.id === id));
    if (!to.length) return res.status(400).json({ error: 'Choose at least one portal' });
    const nameOf = (id) => all.find((p) => p.id === id).name;
    const run = async (jobs) =>
      res.json({
        results: (await inBatches(jobs, 4, ({ work }) => work())).map(({ value }, i) => ({
          portal: nameOf(jobs[i].id),
          what: jobs[i].what,
          ok: value?.ok === true,
          error: value?.ok ? '' : value?.error || 'It did not work',
        })),
      });

    if (Array.isArray(body.copy)) {
      const from = text(body.from);
      if (!all.some((p) => p.id === from)) return res.status(400).json({ error: 'Choose where to copy from' });
      const guids = strings(body.copy, MAX_COPY);
      const links = Object.fromEntries(
        (await inBatches(guids, 4, async (guid) => [guid, await askPortal(from, 'link', { guid }, staff.email)])).map((r, i) => r.value || [guids[i], { ok: false }])
      );
      return run(
        guids.flatMap((guid) =>
          to
            .filter((id) => id !== from)
            .map((id) => ({
              id,
              what: links[guid].title || guid,
              work: async () => (links[guid].ok ? askPortal(id, 'take', links[guid], staff.email) : links[guid]),
            }))
        )
      );
    }
    if (Array.isArray(body.add)) {
      const emails = strings(body.add, 200);
      return run(to.map((id) => ({ id, what: `${emails.length} added`, work: () => askPortal(id, 'add', { emails }, staff.email) })));
    }
    const email = text(body.remove);
    if (!email) return res.status(400).json({ error: 'Nothing to do' });
    return run(to.map((id) => ({ id, what: email, work: () => askPortal(id, 'remove', { email }, staff.email) })));
  });
}

export default withMonitorApi(handler);
