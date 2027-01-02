// /.well-known/assetlinks.json: tells Android that an app and this site belong
// together, so the packaged app opens without a browser bar. Public, as it must
// be, and a 404 until both are set:
//
//   ANDROID_APP_ID        the app's package name, org.example.portal
//   ANDROID_CERT_SHA256   its signing certificate's fingerprint(s), by commas
import { withMonitorApi } from '../../lib/monitor';

const APP = /^[a-zA-Z][\w]*(\.[a-zA-Z][\w]*)+$/;
const FINGERPRINT = /^([0-9A-F]{2}:){31}[0-9A-F]{2}$/;

function handler(req, res) {
  const app = (process.env.ANDROID_APP_ID || '').trim();
  const prints = (process.env.ANDROID_CERT_SHA256 || '')
    .split(',')
    .map((print) => print.trim().toUpperCase())
    .filter((print) => FINGERPRINT.test(print));
  if (!APP.test(app) || !prints.length) return res.status(404).json({ error: 'Not found' });
  if (req.method !== 'GET') {
    res.setHeader('Allow', 'GET');
    return res.status(405).json({ error: 'Method not allowed' });
  }
  res.setHeader('Cache-Control', 'public, max-age=3600');
  return res.json([
    {
      relation: ['delegate_permission/common.handle_all_urls'],
      target: { namespace: 'android_app', package_name: app, sha256_cert_fingerprints: prints },
    },
  ]);
}

export default withMonitorApi(handler);
