// Backup and restore (lib/features/backup.js). OWNERS only — the people in
// ADMIN_EMAILS, whom nothing stored in Redis can add to: a restore rewrites the
// roles themselves.
//
//   GET ?from=...                   -> { format, entries, next } one page
//   POST { format, entries, confirm } -> { written } one part
//
// The browser asks for every page and assembles the file, and sends one back in
// parts, because a single response or request of the whole store can be larger
// than the host allows.
import { audit, requireStaffCtx } from '../../../lib/portal';
import { allowMethods, attempt, text } from '../../../lib/features/http';
import { FORMAT, readPage, writeEntries } from '../../../lib/features/backup';
import { withMonitorApi } from '../../../lib/monitor';

export const config = { maxDuration: 60, api: { bodyParser: { sizeLimit: '4mb' } } };

async function handler(req, res) {
  const staff = await requireStaffCtx(req, res, 'owner');
  if (!staff) return;
  if (!allowMethods(req, res, ['GET', 'POST'])) return;
  await attempt(res, req.method === 'GET' ? 'Could not read the backup' : 'Could not restore that part', async () => {
    if (req.method === 'GET') {
      const from = text(req.query.from);
      const page = await readPage(from || undefined);
      if (!page) return res.status(400).json({ error: 'Bad position' });
      if (!from) await audit(staff.email, 'backup.download', '');
      res.setHeader('Cache-Control', 'no-store');
      return res.json({ format: FORMAT, ...page });
    }
    if (req.body?.format !== FORMAT) return res.status(400).json({ error: 'That is not a backup from this portal' });
    if (req.body?.confirm !== 'RESTORE') return res.status(400).json({ error: 'Type RESTORE to confirm' });
    const result = await writeEntries(req.body.entries);
    if (!result.ok) return res.status(400).json({ error: result.error });
    // After, not before: the audit log is one of the things being restored.
    if (req.body.last === true) await audit(staff.email, 'backup.restore', '');
    return res.json({ written: result.written });
  });
}

export default withMonitorApi(handler);
