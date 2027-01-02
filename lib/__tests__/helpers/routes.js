// Calls a route the way Next does, as somebody: `state.email` is who is signed
// in, and stays so until another call says otherwise.
import path from 'node:path';

export function caller(state) {
  return async function call(name, { as, method = 'GET', query = {}, body, raw, headers = {} } = {}) {
    if (as !== undefined) state.email = as ? `${as}@x.com` : null;
    const handler = (await import(path.join(process.cwd(), 'pages/api', `${name}.js`))).default;
    const out = { status: 200, body: undefined, headers: {} };
    const res = {
      headersSent: false,
      status: (code) => ((out.status = code), res),
      json: (payload) => ((out.body = payload), (res.headersSent = true), res),
      send: (payload) => ((out.body = payload), (res.headersSent = true), res),
      setHeader: (key, value) => ((out.headers[key.toLowerCase()] = value), res),
      write: (chunk) => (out.chunks = [...(out.chunks || []), Buffer.from(chunk)]),
      end: () => ((res.headersSent = true), res),
      destroy: () => (out.cut = true),
    };
    const req = { method, query, body: body ?? {}, headers: { host: 'portal.example', ...headers }, cookies: {}, socket: {} };
    if (raw) req[Symbol.asyncIterator] = async function* read() { yield raw; };
    await handler(req, res);
    return out;
  }
}
