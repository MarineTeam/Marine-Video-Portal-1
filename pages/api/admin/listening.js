// Whether viewers may listen with the screen off, and save for offline.
//
//   GET  -> { listen, downloads, audioFiles, converted }
//   POST { listen, downloads } -> { listen, downloads }
//
// Needs the capability to manage videos, library-wide: turning it on changes
// what every viewer's browser is given (lib/features/listening.js).
import { audit, requireStaffCtx } from '../../../lib/portal';
import { allowMethods, attempt } from '../../../lib/features/http';
import { audioIndex, audioServed, cleanListening, listeningSettings, saveListening } from '../../../lib/features/listening';
import { withMonitorApi } from '../../../lib/monitor';

async function handler(req, res) {
  const staff = await requireStaffCtx(req, res, 'videosManage', { unscoped: true });
  if (!staff) return;
  if (!allowMethods(req, res, ['GET', 'POST'])) return;
  await attempt(res, 'Could not save that', async () => {
    if (req.method === 'GET') {
      return res.json({
        ...(await listeningSettings()),
        audioFiles: audioServed(),
        converted: Object.keys(await audioIndex()).length,
      });
    }
    const settings = cleanListening(req.body);
    await saveListening(settings);
    await audit(staff.email, 'listening.update', `listen ${settings.listen ? 'on' : 'off'}, saving ${settings.downloads}`);
    return res.json(settings);
  });
}

export default withMonitorApi(handler);
