// Children's mode: a signed-in browser that has been handed to a child.
//
//   kid_mode:<hash of the session's id>   string, JSON { profile, at }
//   feature_settings, field `family`      { on, since }
//
// A parent's session holds everything the parent may see. While this is set for
// it, getSession() answers as if nobody were signed in, so every page and route
// in the portal refuses it without knowing that children's mode exists, those
// not yet written included. Only getKid() sees through it, and only the
// children's page uses that. kidGate.js, in front of every request, sends a
// stray page back to /kids; it is a courtesy and not the lock.
//
// The mark is kept here and not in the browser, so clearing or editing what the
// browser holds cannot lift it; signing in again without having signed out
// keeps the same session at Auth0, and so the mark. Signing OUT does end it, and
// getting back in then takes the parent's password.
//
// Runs in front of every request, in one portal in a runtime that has no
// node:crypto and cannot load lib/redis.js. Hence a client of its own.
import { Redis } from '@upstash/redis';
import { KEY_PREFIX } from '../keyPrefix';
import { parseRecord } from './util';

const k = (name) => `${KEY_PREFIX}${name}`;
// Vercel puts a store's own name in front when a project has several.
function setting(...names) {
  for (const name of names) {
    const found = process.env[name] || process.env[Object.keys(process.env).find((key) => key.endsWith(`_${name}`))];
    if (found) return found;
  }
  return undefined;
}
let client = null;
function store() {
  client ||= new Redis({
    url: setting('KV_REST_API_URL', 'UPSTASH_REDIS_REST_URL'),
    token: setting('KV_REST_API_TOKEN', 'UPSTASH_REDIS_REST_TOKEN'),
    automaticDeserialization: false,
  });
  return client;
}

const LOOK_MS = 60 * 1000;
const KEEP_SECONDS = 90 * 24 * 3600;
// Longer than another running copy of this can go on thinking it is not in use.
export const SETTLE_MS = LOOK_MS + 15 * 1000;

let used = { value: false, at: 0 };
// Whether the feature has EVER been turned on. Turning it off again must not
// unlock a browser that a child is holding.
async function inUse() {
  if (used.value || Date.now() - used.at < LOOK_MS) return used.value;
  const value = Boolean(await store().hget(k('feature_settings'), 'family'));
  used = { value, at: Date.now() };
  return value;
}
export const forgetWhatIsKnown = () => {
  used = { value: false, at: 0 };
  last.clear();
};

async function keyOf(session) {
  const sid = session?.internal?.sid;
  if (typeof sid !== 'string' || !sid) return null;
  const hash = await globalThis.crypto.subtle.digest('SHA-256', new TextEncoder().encode(sid));
  return k(`kid_mode:${[...new Uint8Array(hash)].map((b) => b.toString(16).padStart(2, '0')).join('')}`);
}

const last = new Map(); // key -> what it was when it could last be read

// -> { profile } while this session is a child's, or null. When that cannot be
// read it is whatever it last was; never known, it is taken to be a child's,
// except an owner's: nothing stored may lock out an owner (lib/auth.js).
export async function kidOf(session, isOwner = () => false) {
  let key = null;
  try {
    if (!(await inUse())) return null;
    key = await keyOf(session);
    if (!key) return null;
    const kid = parseRecord(await store().get(key));
    if (last.size > 5000) last.clear();
    last.set(key, kid);
    return kid;
  } catch (err) {
    console.error("Could not tell whether this is children's mode:", err);
    if (last.has(key)) return last.get(key);
    // Not known to be in use at all: the portal's own checks need the same
    // database, and refuse when it does not answer.
    return used.value && !isOwner(session?.user?.email) ? { profile: null } : null;
  }
}

export async function startKid(session, profile, now = Date.now()) {
  const key = await keyOf(session);
  if (!key) return false;
  await store().set(key, JSON.stringify({ profile, at: now }), { ex: KEEP_SECONDS });
  last.set(key, { profile });
  return true;
}
export async function stopKid(session) {
  const key = await keyOf(session);
  if (!key) return;
  await store().del(key);
  last.delete(key);
}

// The sign-in client, as the rest of the portal is given it.
export function withKidMode(client, isOwner) {
  return {
    middleware: (...args) => client.middleware(...args),
    getSession: async (...args) => {
      const session = await client.getSession(...args);
      return session && (await kidOf(session, isOwner)) ? null : session;
    },
    // -> { session, profile } only in children's mode.
    getKid: async (...args) => {
      const session = await client.getSession(...args);
      const kid = session ? await kidOf(session, isOwner) : null;
      return kid?.profile ? { session, profile: kid.profile } : null;
    },
    // For the region check, which is about where a request comes from and not
    // about what it may see.
    getAnySession: (...args) => client.getSession(...args),
  };
}
