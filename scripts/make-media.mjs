// Speaks translations and cuts short clips, and puts them in file storage. Run
// every few hours by .github/workflows/media.yml, because both take longer than
// the website's host allows.
//
//   PORTAL_URL                          this portal's address
//   CRON_SECRET                         the portal's own, which proves the caller
//   BUNNY_STORAGE_ZONE, _KEY, _HOST     the same storage zone the portal uses
//   GOOGLE_TTS_KEY                      optional: the voice, from Google Cloud
//
//   node scripts/make-media.mjs --check    only says whether there is work, so
//                                          that nothing is installed for none
//
// Needs ffmpeg. As in make-audio.mjs, addresses of videos are never printed, nor
// what ffmpeg says, and neither is anything that is said in a video.
import { spawn } from 'node:child_process';
import { appendFile, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { captionFile, pictureFilter, placeParts, samplesOf } from './media-parts.mjs';

const need = (name) => {
  const value = (process.env[name] || '').trim();
  if (!value) throw new Error(`${name} is not set`);
  return value;
};
const portal = need('PORTAL_URL').replace(/\/+$/, '');
const secret = need('CRON_SECRET');
const voiceKey = (process.env.GOOGLE_TTS_KEY || '').trim();
const RATE = 24000;
const STOP_AFTER_MS = 45 * 60 * 1000;

async function askPortal(query = '', body = null) {
  const res = await fetch(`${portal}/api/cron/media${query}`, {
    method: body ? 'POST' : 'GET',
    body: body ? JSON.stringify(body) : undefined,
    redirect: 'error',
    headers: { Authorization: `Bearer ${secret}`, 'Content-Type': 'application/json' },
  });
  // A portal with nowhere to keep files has nothing for this to do.
  if (res.status === 404 && !body) return { waiting: 0, clips: [], voices: [] };
  if (!res.ok) throw new Error(`the portal answered ${res.status}`);
  return res.json();
}
const voices = voiceKey ? '&voices=1' : '';

if (process.argv.includes('--check')) {
  const { waiting } = await askPortal(`?peek=1${voices}`);
  console.log(`${waiting} waiting`);
  if (process.env.GITHUB_OUTPUT) await appendFile(process.env.GITHUB_OUTPUT, `waiting=${waiting}\n`);
  process.exit(0);
}

const zone = need('BUNNY_STORAGE_ZONE');
const storageKey = need('BUNNY_STORAGE_KEY');
const host = (process.env.BUNNY_STORAGE_HOST || '').trim() || 'storage.bunnycdn.com';
const folder = await mkdtemp(join(tmpdir(), 'media-'));

// Runs ffmpeg in the work folder. -> what it wrote, when `input` is given.
const ffmpeg = (args, input = null) =>
  new Promise((resolve, reject) => {
    const child = spawn('ffmpeg', ['-loglevel', 'quiet', '-y', ...args], { cwd: folder, stdio: [input ? 'pipe' : 'ignore', input ? 'pipe' : 'ignore', 'ignore'] });
    const out = [];
    child.on('error', () => reject(new Error('ffmpeg could not be started')));
    child.on('close', (code) => (code === 0 ? resolve(Buffer.concat(out)) : reject(new Error('it could not be made'))));
    if (!input) return;
    child.stdout.on('data', (part) => out.push(part));
    child.stdin.on('error', () => {});
    child.stdin.end(input);
  });

async function store(file, path) {
  const res = await fetch(`https://${host}/${zone}/${path}`, {
    method: 'PUT',
    headers: { AccessKey: storageKey, 'Content-Type': 'application/octet-stream' },
    body: await readFile(join(folder, file)),
  });
  if (!res.ok) throw new Error(`storage answered ${res.status}`);
}

async function makeClip({ source, start, end, fit, cues, path }) {
  if (!source) throw new Error('the video has no file to cut from');
  if (cues.length) await writeFile(join(folder, 'words.ass'), captionFile(cues));
  await ffmpeg([
    '-nostdin', '-referer', `${portal}/`, '-ss', String(start), '-t', String(end - start), '-i', source,
    '-filter_complex', pictureFilter(fit, cues.length ? 'words.ass' : ''), '-map', '[out]', '-map', '0:a?',
    '-c:v', 'libx264', '-preset', 'medium', '-crf', '22', '-r', '30', '-c:a', 'aac', '-b:a', '128k', '-ac', '2', '-movflags', '+faststart', 'clip.mp4',
  ]);
  await store('clip.mp4', path);
}

const wait = (ms) => new Promise((done) => setTimeout(done, ms));
async function say(text, { language, voice }) {
  for (let attempt = 0; ; attempt += 1) {
    const res = await fetch('https://texttospeech.googleapis.com/v1/text:synthesize', {
      method: 'POST',
      headers: { 'X-Goog-Api-Key': voiceKey, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        input: { text },
        voice: { languageCode: language, name: voice },
        audioConfig: { audioEncoding: 'LINEAR16', sampleRateHertz: RATE },
      }),
    });
    if (res.ok) return samplesOf(Buffer.from((await res.json()).audioContent, 'base64'));
    if (attempt >= 5 || (res.status !== 429 && res.status < 500)) throw new Error(`the voice service answered ${res.status}`);
    await wait(2000 * 2 ** attempt);
  }
}

async function makeVoice({ parts, language, voice, path }) {
  if (!parts.length) throw new Error('there is nothing to say');
  const spoken = new Array(parts.length);
  let next = 0;
  await Promise.all(
    Array.from({ length: 4 }, async () => {
      while (next < parts.length) {
        const i = next;
        next += 1;
        spoken[i] = await say(parts[i].text, { language, voice });
      }
    })
  );
  const places = placeParts(parts, spoken.map((s) => s.length / 2 / RATE));
  const pieces = [];
  let written = 0;
  for (const [i, { at, speed }] of places.entries()) {
    const sound = speed > 1.01 ? await ffmpeg(['-f', 's16le', '-ar', String(RATE), '-ac', '1', '-i', 'pipe:0', '-filter:a', `atempo=${speed.toFixed(3)}`, '-f', 's16le', 'pipe:1'], spoken[i]) : spoken[i];
    const quiet = Math.max(0, Math.round(at * RATE) * 2 - written);
    pieces.push(Buffer.alloc(quiet), sound);
    written += quiet + sound.length;
  }
  await writeFile(join(folder, 'voice.raw'), pieces);
  await ffmpeg(['-nostdin', '-f', 's16le', '-ar', String(RATE), '-ac', '1', '-i', 'voice.raw', '-c:a', 'libmp3lame', '-b:a', '64k', 'voice.mp3']);
  await store('voice.mp3', path);
}

const started = Date.now();
const work = await askPortal(`?work=1${voices}`);
const jobs = [...work.clips.map((job) => ['clip', makeClip, job]), ...work.voices.map((job) => ['voice', makeVoice, job])];
let made = 0;
let failed = 0;
for (const [kind, make, job] of jobs) {
  if (Date.now() - started > STOP_AFTER_MS) break;
  let ok = true;
  try {
    await make(job);
    made += 1;
  } catch (err) {
    ok = false;
    failed += 1;
    console.log(`${kind} ${job.id}: ${err.message}`);
  }
  // Said either way, so that one that cannot be made is not tried for ever.
  await askPortal('', { kind, id: job.id, ok }).catch((err) => console.log(`${kind} ${job.id}: ${err.message}`));
}
await rm(folder, { recursive: true, force: true });
console.log(`${made} made, ${failed} failed`);
if (failed && !made) process.exitCode = 1;
