// One part of a file being uploaded (see api/admin/handouts).
//
//   PUT ?video=... or ?series=...&id=...&part=N   the bytes -> { got }
//
// Parts are taken strictly in order and must be exactly the size they were
// announced as, and the first must begin as its type does.
import { requireStaffCtx } from '../../../lib/portal';
import { allowMethods, attempt, text } from '../../../lib/features/http';
import { gotPart, handoutsOn, looksLike, partPath } from '../../../lib/features/handouts';
import { staffTarget } from '../../../lib/features/handoutStaff';
import { PART_BYTES } from '../../../lib/features/handoutRules';
import { putFile } from '../../../lib/features/storage';
import { withMonitorApi } from '../../../lib/monitor';

export const config = { maxDuration: 60, api: { bodyParser: false } };

async function readBody(req, most) {
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > most) return null;
    chunks.push(chunk);
  }
  return Buffer.concat(chunks);
}

async function handler(req, res) {
  const staff = await requireStaffCtx(req, res, 'videosManage');
  if (!staff) return;
  if (!allowMethods(req, res, ['PUT'])) return;
  await attempt(res, 'Could not store that part', async () => {
    const target = await staffTarget(staff, req.query);
    const item = target && (await handoutsOn(target)).find((h) => h.id === text(req.query.id) && h.kind === 'file');
    if (!item) return res.status(404).json({ error: 'Not found' });
    const part = Number(text(req.query.part));
    if (!Number.isInteger(part) || part !== item.got || part >= item.parts) {
      return res.status(409).json({ error: 'That part was not expected. Delete the file and add it again.' });
    }
    const expected = Math.min(PART_BYTES, item.size - part * PART_BYTES);
    const bytes = await readBody(req, expected);
    if (!bytes || bytes.length !== expected) return res.status(400).json({ error: 'That part is the wrong size' });
    if (part === 0 && !looksLike(item.name, bytes)) {
      return res.status(400).json({ error: 'The file is not what its name says it is' });
    }
    await putFile(partPath(item.id, part), bytes);
    await gotPart(target, item.id, part);
    return res.json({ got: part + 1 });
  });
}

export default withMonitorApi(handler);
