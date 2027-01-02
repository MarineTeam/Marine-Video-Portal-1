// The other portals, for the owners who run several.
//
//   PEER_PORTALS   'Name|https://portal.example, Other|https://other.example'
//   PEER_SECRET    the same 32 or more characters in every one of them
//   peer_nonce:<nonce>   a request already answered, ten minutes
//
// Each portal keeps its own viewers, sign-in and database. What crosses between
// them is a signed request from one server to another, naming the owner who
// asked. The portal that receives it decides for itself: the signature must be
// good, recent, meant for it and not seen before, AND that person must be an
// owner there too. Being an owner of one portal gives nothing in another.
import { createHmac, randomUUID, timingSafeEqual } from 'node:crypto';
import {
  allVideos,
  anyVideo,
  appBaseUrl,
  approveViewers,
  audit,
  auditEntries,
  db,
  k,
  listViewers,
  normalizeEmail,
  removeViewer,
  siteName,
  staffCtxForEmail,
  videoFileUrl,
} from '../portal';
import { startImport } from './imports';
import { detailsOf } from './prepare';
import { cleanLine, isGuid } from './util';
import { libraryMark } from './videoService';

const env = (name) => (process.env[name] || '').trim();
const RECENT_MS = 5 * 60 * 1000;
const secret = () => (env('PEER_SECRET').length >= 32 ? env('PEER_SECRET') : '');
const origin = (raw) => {
  try {
    const url = new URL(raw);
    return url.protocol === 'https:' || url.hostname === 'localhost' || url.hostname === '127.0.0.1' ? url.origin : null;
  } catch {
    return null;
  }
};

// [{ id, name, url }]; `id` is the host, which is how the admin page names one.
export function peerPortals() {
  if (!secret()) return [];
  return env('PEER_PORTALS')
    .split(',')
    .map((part) => {
      const [name, address] = part.split('|').map((s) => s.trim());
      const url = origin(address || '');
      return url && name ? { id: new URL(url).host, name, url } : null;
    })
    .filter((peer) => peer && peer.url !== origin(appBaseUrl()));
}
export const peersOn = () => Boolean(secret() && peerPortals().length);

const sign = (time, nonce, audience, payload) =>
  createHmac('sha256', secret()).update([time, nonce, audience, payload].join('\n')).digest('base64url');

// The request a portal sends: what fetch() needs.
export function sealed(peerUrl, payload, now = Date.now()) {
  const text = JSON.stringify(payload);
  const [time, nonce] = [String(now), randomUUID()];
  return {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-peer-time': time, 'x-peer-nonce': nonce, 'x-peer-signature': sign(time, nonce, peerUrl, text) },
    body: JSON.stringify({ payload: text }),
  };
}

// -> the payload of a genuine request, or null. Closed on any doubt, a database
// that cannot be reached included.
export async function opened(req, now = Date.now()) {
  const here = origin(appBaseUrl());
  const [time, nonce, signature] = ['time', 'nonce', 'signature'].map((name) => req.headers[`x-peer-${name}`]);
  const text = req.body?.payload;
  if (!secret() || !here || [time, nonce, signature, text].some((v) => typeof v !== 'string')) return null;
  if (!/^\d{13}$/.test(time) || Math.abs(now - Number(time)) > RECENT_MS || !/^[0-9a-f-]{36}$/.test(nonce)) return null;
  const wanted = Buffer.from(sign(time, nonce, here, text));
  const given = Buffer.from(signature);
  if (given.length !== wanted.length || !timingSafeEqual(given, wanted)) return null;
  if ((await db().set(k(`peer_nonce:${nonce}`), 'seen', { nx: true, ex: 600 })) !== 'OK') return null;
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

// --- What a portal does for an owner, asked from here or from another -------

const EMAIL = /^[^\s@,;]{1,64}@[^\s@,;]{1,190}\.[^\s@,;]{2,24}$/;
const fail = (error) => ({ ok: false, error });

const ACTIONS = {
  hello: async () => ({ name: (await siteName()) || '', mark: libraryMark() }),
  videos: async () => ({
    videos: (await allVideos())
      .sort((a, b) => Date.parse(b.dateUploaded || 0) - Date.parse(a.dateUploaded || 0))
      .slice(0, 500)
      .map(({ guid, title, length, dateUploaded }) => ({ guid, title, length, dateUploaded })),
  }),
  people: async () => ({ people: (await listViewers()).map(({ email, lastSeen, groups }) => ({ email, lastSeen, groups })) }),
  activity: async () => ({
    entries: (await auditEntries()).slice(0, 60).map(({ at, actor, action, detail }) => ({ at, actor, action, detail })),
  }),
  add: async ({ emails }, actor) => {
    const clean = [...new Set((Array.isArray(emails) ? emails : []).map((e) => normalizeEmail(e)))].filter((e) => EMAIL.test(e || '')).slice(0, 200);
    if (!clean.length) return fail('No email addresses to add');
    return { added: await approveViewers(clean, actor) };
  },
  // Plain viewers only: taking someone's role away is done where they hold it.
  remove: async ({ email }, actor) => {
    const who = normalizeEmail(email);
    const staff = who && (await staffCtxForEmail(who));
    if (!who) return fail('Who?');
    if (staff.owner || staff.isStaff) return fail('They have a role there, so remove them from that portal itself');
    await removeViewer(who, actor);
    return {};
  },
  link: async ({ guid }) => {
    const video = isGuid(guid) ? await anyVideo(guid) : null;
    const url = video && (await videoFileUrl(guid, 6 * 3600));
    if (!url) return fail('That video has no file that can be copied');
    // Asked for first, so a missing file is said now and not by a failed video.
    const there = await fetch(url, { method: 'HEAD', signal: AbortSignal.timeout(10000) }).catch(() => null);
    if (!there?.ok) return fail('bunny.net has no MP4 of that video. Turn on MP4 Fallback in its library.');
    return { title: video.title, url, mark: libraryMark(), details: await detailsOf(video) };
  },
  take: async ({ title, url, details, mark }, actor) => {
    if (mark === libraryMark()) return fail('It uses the same bunny.net library, so the video is already there');
    const made = await startImport({ title, url, source: 'portal', details });
    if (!made.ok) return fail(made.error);
    await audit(actor, 'portals.copy', cleanLine(title, 150));
    return {};
  },
};

// -> { ok: true, ... } or { ok: false, error }
export async function perform(action, body, actor) {
  if (!Object.hasOwn(ACTIONS, action)) return fail('That portal does not know how to do that');
  if (!(await staffCtxForEmail(actor)).owner) return fail('You are not an owner of that portal');
  return { ok: true, ...(await ACTIONS[action](body || {}, actor)) };
}

// The same, in this portal ('here') or another.
export async function askPortal(id, action, body, actor) {
  if (id === 'here') return perform(action, body, actor);
  const peer = peerPortals().find((p) => p.id === id);
  if (!peer) return fail('There is no such portal');
  try {
    const res = await fetch(`${peer.url}/api/peer`, {
      ...sealed(peer.url, { action, body, actor }),
      redirect: 'error',
      signal: AbortSignal.timeout(25000),
    });
    if (res.status === 404) return fail('It did not accept the request. Check that PEER_SECRET and its own address are the same there.');
    const answer = await res.json().catch(() => null);
    return answer && typeof answer.ok === 'boolean' ? answer : fail(`It answered ${res.status}`);
  } catch (err) {
    console.error('Another portal did not answer:', err?.name || err);
    return fail('It did not answer');
  }
}
