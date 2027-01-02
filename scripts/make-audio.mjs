// Makes an MP3 of each video that has none, and puts it in file storage.
// Run every night by .github/workflows/audio.yml: turning an hour of video into
// audio takes minutes, which is longer than the website's host allows.
//
//   PORTAL_URL                          this portal's address
//   CRON_SECRET                         the portal's own, which proves the caller
//   BUNNY_STORAGE_ZONE, _KEY, _HOST     the same storage zone the portal uses
//
// Needs ffmpeg and nothing else. The portal says which videos are waiting and
// gives a short-lived address for each. Those addresses are as good as the
// videos, so they are never printed, and neither is what ffmpeg says, which
// quotes them.
import { spawn } from 'node:child_process';
import { readFile, rm, mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const need = (name) => {
  const value = (process.env[name] || '').trim();
  if (!value) throw new Error(`${name} is not set`);
  return value;
};
const portal = need('PORTAL_URL').replace(/\/+$/, '');
const secret = need('CRON_SECRET');
const zone = need('BUNNY_STORAGE_ZONE');
const storageKey = need('BUNNY_STORAGE_KEY');
const host = (process.env.BUNNY_STORAGE_HOST || '').trim() || 'storage.bunnycdn.com';
const STOP_AFTER_MS = 45 * 60 * 1000;

async function askPortal(options) {
  const res = await fetch(`${portal}/api/cron/audio`, {
    ...options,
    redirect: 'error',
    headers: { Authorization: `Bearer ${secret}`, 'Content-Type': 'application/json' },
  });
  if (!res.ok) throw new Error(`The portal answered ${res.status}`);
  return res.json();
}

const convert = (source, file) =>
  new Promise((resolve, reject) => {
    const args = ['-nostdin', '-loglevel', 'quiet', '-y', '-referer', `${portal}/`, '-i', source];
    // Speech, in mono at 64 kbit/s: about 30 MB an hour.
    const ffmpeg = spawn('ffmpeg', [...args, '-vn', '-ac', '1', '-c:a', 'libmp3lame', '-b:a', '64k', file], { stdio: 'ignore' });
    ffmpeg.on('error', () => reject(new Error('ffmpeg could not be started')));
    ffmpeg.on('close', (code) => (code === 0 ? resolve() : reject(new Error('it could not be converted'))));
  });

const started = Date.now();
const folder = await mkdtemp(join(tmpdir(), 'audio-'));
const { jobs, waiting } = await askPortal({});
console.log(`${waiting} waiting`);
let made = 0;
let failed = 0;
for (const { guid, source, path } of jobs) {
  if (Date.now() - started > STOP_AFTER_MS) break;
  const file = join(folder, 'audio.mp3');
  try {
    await convert(source, file);
    const res = await fetch(`https://${host}/${zone}/${path}`, {
      method: 'PUT',
      headers: { AccessKey: storageKey, 'Content-Type': 'application/octet-stream' },
      body: await readFile(file),
    });
    if (!res.ok) throw new Error(`storage answered ${res.status}`);
    await askPortal({ method: 'POST', body: JSON.stringify({ guid }) });
    made += 1;
  } catch (err) {
    failed += 1;
    console.log(`${guid}: ${err.message}`);
  }
}
await rm(folder, { recursive: true, force: true });
console.log(`${made} made, ${failed} failed`);
// One that has no downloadable file is to be expected; none working is not.
if (failed && !made) process.exitCode = 1;
