// Turns off the weekly email from the link in it.
//
//   POST ?token=... -> { ok }
//
// PUBLIC, deliberately: the person may not be signed in, and a mail program's
// own Unsubscribe button calls this with no session at all (RFC 8058). The
// token is the gate. It is signed for one address, and the only thing it can do
// is stop that address's weekly email. POST only, because mail scanners open
// every link in a message: a GET that unsubscribed would do so on delivery.
import { allowMethods, attempt } from '../../lib/features/http';
import { digestSet, readUnsubscribeToken } from '../../lib/features/digestStore';
import { withMonitorApi } from '../../lib/monitor';

async function handler(req, res) {
  if (!allowMethods(req, res, ['POST'])) return;
  const email = readUnsubscribeToken(req.query.token);
  if (!email) return res.status(403).json({ error: 'That link is not valid' });
  await attempt(res, 'Could not save that', async () => {
    await digestSet(email, false);
    return res.json({ ok: true });
  });
}

export default withMonitorApi(handler);
