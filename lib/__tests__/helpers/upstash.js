// A local stand-in for Upstash: its REST protocol in front of a throwaway
// redis-server. The REAL @upstash/redis client talks to it, so a test through
// lib/redis.js covers what a mock cannot: how the client encodes a command, how
// it reads the answer back, and what Redis does in between.
import http from 'node:http';
import { startRedis } from './localRedis';

export async function startUpstash() {
  const { client, stop } = await startRedis();
  const run = async (command) => {
    const args = command.map((arg) => (typeof arg === 'object' && arg !== null ? JSON.stringify(arg) : String(arg)));
    try {
      return { result: await client.call(...args) };
    } catch (err) {
      return { error: err.message };
    }
  };
  const encode = (value) =>
    Array.isArray(value)
      ? value.map(encode)
      : typeof value === 'string' && value !== 'OK'
        ? Buffer.from(value).toString('base64')
        : value;
  const server = http.createServer((req, res) => {
    let raw = '';
    req.on('data', (chunk) => (raw += chunk));
    req.on('end', async () => {
      const body = JSON.parse(raw);
      const base64 = req.headers['upstash-encoding'] === 'base64';
      const answer = async (command) => {
        const out = await run(command);
        return base64 && 'result' in out ? { result: encode(out.result) } : out;
      };
      let out;
      if (req.url.startsWith('/pipeline') || req.url.startsWith('/multi-exec')) {
        out = [];
        for (const command of body) out.push(await answer(command));
      } else {
        out = await answer(body);
        if (out.error) res.statusCode = 400;
      }
      res.setHeader('content-type', 'application/json');
      res.end(JSON.stringify(out));
    });
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  return {
    url: `http://127.0.0.1:${server.address().port}`,
    call: client.call,
    stop: async () => {
      server.closeAllConnections?.();
      await new Promise((resolve) => server.close(resolve));
      await stop();
    },
  };
}
