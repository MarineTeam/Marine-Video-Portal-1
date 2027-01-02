// The weekly encrypted backups (lib/features/backupStore.js). OWNERS only, like
// api/admin/backup.
//
//   GET            -> { problem, backups: [{ name, size, at }] }
//   GET ?name=...  -> that backup, decrypted: the file Restore takes
//   POST           -> { name, items } makes one now
import { audit, requireStaffCtx } from '../../../lib/portal';
import { backupProblem, isBackupName, listBackups, makeBackup, openBackup } from '../../../lib/features/backupStore';
import { allowMethods, attempt, text } from '../../../lib/features/http';
import { withMonitorApi } from '../../../lib/monitor';

export const config = { maxDuration: 60, api: { responseLimit: false } };
const CHUNK = 1024 * 1024;

async function handler(req, res) {
  const staff = await requireStaffCtx(req, res, 'owner');
  if (!staff) return;
  if (!allowMethods(req, res, ['GET', 'POST'])) return;
  await attempt(res, 'Could not reach the backups', async () => {
    const problem = backupProblem();
    res.setHeader('Cache-Control', 'no-store');
    if (req.method === 'POST') {
      if (problem) return res.status(409).json({ error: `Not yet: ${problem}` });
      const made = await makeBackup();
      await audit(staff.email, 'backup.store', made.name);
      return res.json(made);
    }
    const name = text(req.query.name);
    if (!name) return res.json({ problem, backups: problem ? [] : await listBackups() });
    if (problem || !isBackupName(name)) return res.status(404).json({ error: 'Not found' });
    let content;
    try {
      content = await openBackup(name);
    } catch {
      return res.status(409).json({ error: 'It could not be opened. Was BACKUP_KEY changed since it was made?' });
    }
    if (!content) return res.status(404).json({ error: 'Not found' });
    await audit(staff.email, 'backup.download', name);
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    const bytes = Buffer.from(content);
    for (let i = 0; i < bytes.length; i += CHUNK) res.write(bytes.subarray(i, i + CHUNK));
    return res.end();
  });
}

export default withMonitorApi(handler);
