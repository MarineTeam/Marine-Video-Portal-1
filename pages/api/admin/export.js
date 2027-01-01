// A CSV file of viewers, share links, watch activity or the audit log.
//
//   GET ?type=viewers|shares|activity|audit
//
// Each needs the capability that already shows the same thing on screen
// (lib/features/exports.js). Downloading one is itself recorded.
import { audit, requireStaffCtx } from '../../../lib/portal';
import { allowMethods, attempt } from '../../../lib/features/http';
import { EXPORTS } from '../../../lib/features/exports';
import { withMonitorApi } from '../../../lib/monitor';

export const config = { maxDuration: 60 };

async function handler(req, res) {
  const type = Object.keys(EXPORTS).find((name) => name === req.query.type);
  // An unknown type still meets the guard first, so this route answers a
  // stranger the same way whatever they ask it.
  const staff = await requireStaffCtx(req, res, type ? EXPORTS[type].cap : 'auditRead', { unscoped: true });
  if (!staff) return;
  if (!allowMethods(req, res, ['GET'])) return;
  if (!type) return res.status(400).json({ error: 'Unknown export' });
  await attempt(res, 'Could not build the file', async () => {
    const csv = await EXPORTS[type].build();
    await audit(staff.email, 'export.csv', type);
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="${type}-${new Date().toISOString().slice(0, 10)}.csv"`);
    res.setHeader('Cache-Control', 'no-store');
    return res.status(200).send(csv);
  });
}

export default withMonitorApi(handler);
