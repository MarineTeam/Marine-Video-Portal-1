// Who asked for the weekly email, and who has been sent this week's.
//
//   digest_optin          hash, email -> when they turned it on
//   digest_sent:<week>    set of emails, gone after three weeks
import { createHmac, timingSafeEqual } from 'node:crypto';
import { db, k, normalizeEmail, signingSecret } from '../portal';

const OPTIN = () => k('digest_optin');
const SENT = (week) => k(`digest_sent:${week}`);

export const digestOn = async (email) => Boolean(await db().hexists(OPTIN(), email));
export const digestSet = (email, on) =>
  on ? db().hset(OPTIN(), { [email]: new Date().toISOString() }) : db().hdel(OPTIN(), email);
export const digestForget = (email) => db().hdel(OPTIN(), email);
export const digestRecipients = async () => ((await db().hkeys(OPTIN())) || []).map(String).sort();

// The day the week began (Monday), which names it.
export function weekOf(now = Date.now()) {
  const day = new Date(now);
  const sinceMonday = (day.getUTCDay() + 6) % 7;
  return new Date(Date.UTC(day.getUTCFullYear(), day.getUTCMonth(), day.getUTCDate() - sinceMonday))
    .toISOString()
    .slice(0, 10);
}

// Claimed BEFORE sending, so a second run — or the scheduler delivering twice,
// which it may — cannot send a second copy.
export async function claimDigest(week, email) {
  const added = await db().sadd(SENT(week), email);
  await db().expire(SENT(week), 21 * 24 * 3600);
  return Number(added) === 1;
}
export const releaseDigest = (week, email) => db().srem(SENT(week), email);
export const alreadySent = async (week) => new Set(((await db().smembers(SENT(week))) || []).map(String));

// --- The unsubscribe link ---------------------------------------------------
//
// Works without signing in, as it must. The token says which address and proves
// this portal issued it; the only thing it can do is turn that one email off.
const sign = (email) => createHmac('sha256', signingSecret()).update(`digest-unsubscribe:${email}`).digest('base64url');

export function unsubscribeToken(email) {
  return signingSecret() ? `${Buffer.from(email).toString('base64url')}.${sign(email)}` : null;
}

export function readUnsubscribeToken(token) {
  if (typeof token !== 'string' || token.length > 600 || !signingSecret()) return null;
  const [encoded, signature, extra] = token.split('.');
  if (!encoded || !signature || extra !== undefined) return null;
  const email = Buffer.from(encoded, 'base64url').toString('utf8');
  if (!email || normalizeEmail(email) !== email) return null;
  const given = Buffer.from(signature);
  const wanted = Buffer.from(sign(email));
  return given.length === wanted.length && timingSafeEqual(given, wanted) ? email : null;
}
