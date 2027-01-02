// Recordings coming into the library by themselves, and files brought in from an
// address (lib/features/recordings.js, imports.js).
//
//   GET                  -> { imports, services }
//   POST { look: true }  -> { events }   move everything along now
//   POST { url, title }  -> { ok }       bunny fetches the file itself
//   DELETE ?id=...       -> { ok }       take one off this list; the video stays
import { allowHourly, audit, requireStaffCtx } from '../../../lib/portal';
import { allowMethods, attempt, text } from '../../../lib/features/http';
import { dropImport, listImports, oneAtATime, settleImports, startImport } from '../../../lib/features/imports';
import { listEvents } from '../../../lib/features/liveStore';
import { services, tendRecordings } from '../../../lib/features/recordings';
import { withMonitorApi } from '../../../lib/monitor';

export const config = { maxDuration: 60 };

async function handler(req, res) {
  const staff = await requireStaffCtx(req, res, 'videosManage', { unscoped: true });
  if (!staff) return;
  if (!allowMethods(req, res, ['GET', 'POST', 'DELETE'])) return;
  await attempt(res, 'Could not look for recordings', async () => {
    if (req.method === 'GET') {
      await oneAtATime(() => settleImports()).catch((err) => console.error('Could not look at the imports:', err));
      return res.json({
        services: services(),
        imports: (await listImports()).map(({ id, title, source, at, guid, state }) => ({ id, title, source, at, guid, state })),
      });
    }
    if (req.method === 'DELETE') {
      await dropImport(text(req.query.id));
      return res.json({ ok: true });
    }
    if (req.body?.look === true) {
      const found = await tendRecordings();
      const titles = Object.fromEntries((await listEvents()).map((e) => [e.id, e.title]));
      return res.json({ events: Object.entries(found?.events || {}).map(([id, state]) => ({ title: titles[id] || '', state })) });
    }
    if (!(await allowHourly('import', staff.email, 30))) return res.status(429).json({ error: 'That is the limit for now. Try again later.' });
    const made = await startImport({ url: text(req.body?.url), title: req.body?.title, source: 'link' });
    if (!made.ok) return res.status(400).json({ error: made.error });
    await audit(staff.email, 'video.import', made.item.title);
    return res.json({ ok: true });
  });
}

export default withMonitorApi(handler);
