// What another of the owner's portals asks of this one.
//
//   POST { payload }, signed -> { ok, ... }
//
// NOT for browsers. Its caller is a sibling portal's server, proven by a
// signature made with PEER_SECRET (lib/features/peers.js), on behalf of a person
// who must be an owner here as well. To anything else it is a 404, as it is when
// no secret is set.
import { attempt, text } from '../../lib/features/http';
import { opened, perform } from '../../lib/features/peers';
import { withMonitorApi } from '../../lib/monitor';

export const config = { maxDuration: 60 };

async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  const missing = () => res.status(404).json({ error: 'Not found' });
  if (req.method !== 'POST') return missing();
  await attempt(res, 'Could not do that here', async () => {
    const request = await opened(req).catch((err) => {
      console.error('Could not check a request from another portal:', err);
      return null;
    });
    if (!request) return missing();
    return res.json(await perform(text(request.action), request.body, text(request.actor)));
  });
}

export default withMonitorApi(handler);
