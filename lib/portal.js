// The seam between this repo and lib/features/*.
//
// The feature modules (series, notes, required viewing, digest, and so on) are
// the same code in the sibling portals. Everything that differs — how a caller
// is authorized, how the library is read, how Redis, mail and push are reached
// — is behind the functions here, so a feature never reaches past this file.
//
// It adds NO access rule of its own. Each function calls the repo's existing
// checks, and the order for a viewer is the watch page's: signed in, approved
// or staff, region, verified email (when enforced), group grants, publish
// window (staff exempt).
import { auth0, getSession } from './auth0';
import { redis, rawRedis, k } from './redis';
import { emailsHoldingCapability, getAccess, requireCapability } from './roles';
import { isVerified } from './verification';
import { isGeoAllowed } from './geo';
import {
  canSeeVideo,
  filterVideos,
  groupIdsForEmail,
  listGroups as listGroupRecords,
  resolveAccess,
} from './groups';
import { isScoped, videoInScope } from './staffScopeRules';
import { filterScheduled, getSchedule, isVisibleFor, listSchedules } from './schedule';
import { loadReview } from './review';
import { getEmbedUrl, getThumbnailUrl, getVideoFileUrl, isVideoId, updateVideoTitle } from './bunny';
import { findVideo, listAllVideos } from './videoLibrary';
import { allow as allowOften, allowCostly, allowWriting } from './ratelimit';
import { getAudit, logAudit } from './audit';
import { sendToEmails } from './push';
import { mailEnabled as mailOn, sendMail as deliver } from './mail';
import { getSiteName } from './brandingStore';
import { getShares, isExpired } from './shareBundle';
import { getVideoMeta, listVideoMeta, setVideoMeta } from './videoMetaStore';
import { formatChaptersText } from './videoMeta';
import { forgetViewerData } from './viewerData';
import { endAccess } from './viewerRemoval';
import { displayName } from './comments';
import {
  getTranscript,
  getTranscriptLanguages,
  setTranscript,
  setTranscriptLanguage,
  setTranscriptLanguages,
} from './captionsStore';
import { normalizeSpokenText } from './captions';

export { k };
export const normalizeEmail = (email) => String(email || '').trim().toLowerCase();
export const normalizeSpoken = normalizeSpokenText;
export const db = () => redis;
export const rawDb = () => rawRedis();
export const KEY_PREFIX = k('');
export const LOGIN_URL = '/api/auth/login';
export { watchHref } from './watchPath';
export { loadReview } from './review';

// The names the features use -> this repo's capabilities. No new capability
// exists for any of them: each is the one that already covers that kind of act.
export const CAPS = {
  videosManage: 'videos:manage',
  commentsManage: 'comments:manage',
  viewersRead: 'viewers:manage',
  sharesRead: 'shares:manage',
  analyticsRead: 'analytics:read',
  auditRead: 'audit:read',
  groupsManage: 'groups:manage',
};

// --- Who is calling ---------------------------------------------------------

async function groupIdsOf(email) {
  try {
    return await groupIdsForEmail(email);
  } catch {
    return [];
  }
}

async function approvalOf(email) {
  const [approved, who] = await Promise.all([redis.sismember(k('approved_viewers'), email), getAccess(email)]);
  return { approved: Boolean(approved) || who.staff, who };
}

const viewerCtx = async (email, who) => ({
  email,
  owner: who.owner,
  staff: who.staff,
  groupIds: await groupIdsOf(email),
});

// A signed-in, approved viewer in an allowed region with a verified address
// (when that is enforced), or null after this has already answered.
export async function requireViewerCtx(req, res) {
  const session = await getSession(req, res);
  const email = normalizeEmail(session?.user?.email);
  if (!email) {
    res.status(401).json({ error: 'Not signed in' });
    return null;
  }
  const { approved, who } = await approvalOf(email);
  if (!approved) {
    res.status(403).json({ error: 'Not approved' });
    return null;
  }
  if (!(await isGeoAllowed(req, email, who.staff))) {
    res.status(403).json({ error: 'Not available in your region' });
    return null;
  }
  if (!(await isVerified(session, { staff: who.staff }))) {
    res.status(403).json({ error: 'Please verify your email address' });
    return null;
  }
  return viewerCtx(email, who);
}

// The same access decision for an address with no session — used when something
// is about to be SENT to that person. Null when they are not approved. Region
// and verification are not checked: both are read from a request, and opening
// what was sent goes through the ordinary gate.
export async function ctxForEmail(raw) {
  const email = normalizeEmail(raw);
  if (!email) return null;
  const { approved, who } = await approvalOf(email);
  return approved ? viewerCtx(email, who) : null;
}

// For getServerSideProps. Returns { redirect } or { props } for PortalShell.
export async function pageViewer({ req, res, resolvedUrl }) {
  const session = await getSession(req, res);
  const email = normalizeEmail(session?.user?.email);
  if (!email) {
    return {
      redirect: { destination: `${LOGIN_URL}?returnTo=${encodeURIComponent(resolvedUrl)}`, permanent: false },
    };
  }
  const home = { redirect: { destination: '/', permanent: false } };
  const { approved, who } = await approvalOf(email);
  if (!approved) return home;
  if (!(await isGeoAllowed(req, email, who.staff))) return home;
  if (!(await isVerified(session, { staff: who.staff }))) return home;
  return { props: { isAdmin: who.staff } };
}

// The browser's own session, children's mode or not: only for starting and
// ending that mode.
export const currentSession = (req, res) => auth0.getAnySession(req, res);

// A child in a browser a parent has handed over, or null after a refusal. The
// parent must still be let in; the child has what an ordinary viewer in the
// parent's groups has, whatever role the parent holds.
export async function requireKidCtx(req, res) {
  const kid = await auth0.getKid(req, res);
  const refuse = (status, error) => {
    res.status(status).json({ error });
    return null;
  };
  const email = normalizeEmail(kid?.session.user?.email);
  if (!email) return refuse(401, 'Not signed in');
  const ctx = await ctxForEmail(email);
  if (!ctx) return refuse(403, 'Not approved');
  if (!(await isGeoAllowed(req, email, ctx.staff))) return refuse(403, 'Not available in your region');
  if (!(await isVerified(kid.session, { staff: ctx.staff }))) return refuse(403, 'Please verify your email address');
  return { ...ctx, owner: false, staff: false, session: kid.session, profile: kid.profile };
}

// For the children's page.
export async function pageKid({ req, res }) {
  return (await auth0.getKid(req, res)) ? { props: {} } : { redirect: { destination: '/', permanent: false } };
}
// A signed, short-lived address of the player, for somebody who may watch.
export const embedUrl = (guid) => getEmbedUrl(guid, 4 * 3600);

// A staff member holding `cap` (a CAPS name, or 'owner'), or null after a 403.
// `unscoped` refuses group-scoped staff: for anything portal-wide.
// 'any' asks only that they hold something CAPS lists: for the Tools tab, whose
// sections each have their own gate.
export async function requireStaffCtx(req, res, cap, { unscoped = false } = {}) {
  const auth = await requireCapability(req, res, CAPS[cap] || (await anyHeld(cap, req, res)) || 'roles:manage');
  if (!auth) return null;
  if ((cap === 'owner' && !auth.owner) || (unscoped && isScoped(auth))) {
    res.status(403).json({ error: 'Forbidden' });
    return null;
  }
  return staffCtx(auth);
}

async function anyHeld(cap, req, res) {
  const email = cap === 'any' ? normalizeEmail((await getSession(req, res))?.user?.email) : '';
  if (!email) return null;
  const { capabilities } = await getAccess(email);
  return Object.values(CAPS).find((name) => capabilities.includes(name));
}

function staffCtx(auth) {
  return {
    email: auth.email,
    owner: auth.owner,
    isStaff: Boolean(auth.staff),
    scoped: isScoped(auth),
    can: (name) => (name === 'owner' ? auth.owner : auth.capabilities.includes(CAPS[name])),
    videoAllowed: (video) => videoInScope(auth, video),
  };
}

// What an address may do as staff, with no session. For notifications.
export async function staffCtxForEmail(email) {
  return staffCtx(await getAccess(normalizeEmail(email)));
}

// --- The library ------------------------------------------------------------

const shape = (video, schedules = {}, review = null) => ({
  guid: video.guid,
  title: video.title || 'Untitled',
  length: video.length || 0,
  collectionId: video.collectionId || '',
  dateUploaded: video.dateUploaded || null,
  // When it became watchable: uploaded, published, and inside its window.
  publishedAt: latest(video.dateUploaded, schedules[video.guid]?.publishAt, review?.entries[video.guid]?.at),
  thumbnail: getThumbnailUrl(video) || null,
});

function latest(...dates) {
  const times = dates.map((v) => (v ? new Date(v).getTime() : NaN)).filter(Number.isFinite);
  return times.length ? new Date(Math.max(...times)).toISOString() : null;
}

async function lookUp(guid) {
  if (typeof guid !== 'string') return null;
  try {
    return await findVideo(guid);
  } catch {
    return null;
  }
}

// One video as this viewer may watch it, or null. Null covers missing, out of
// scope and outside the window alike, so a caller can only answer 404.
export async function visibleVideo(ctx, guid) {
  const video = await lookUp(guid);
  if (!video) return null;
  const access = await resolveAccess(ctx.email, { staff: ctx.staff });
  if (!canSeeVideo(access, video)) return null;
  if (!ctx.staff && !isVisibleFor(await getSchedule(video.guid), access.groupIds)) return null;
  return shape(video);
}

// Any video by id, with no viewer check. Staff routes only, after videoAllowed.
export async function anyVideo(guid) {
  const video = await lookUp(guid);
  return video ? shape(video) : null;
}

// A signed address of the video's ordinary file, which stops working
// after ttlSeconds, or null. Listening, saving for offline and the audio job
// use it (lib/features/listening.js), each after its own check of who may.
export async function videoFileUrl(guid, ttlSeconds) {
  return (isVideoId(guid) && getVideoFileUrl({ guid }, ttlSeconds)) || null;
}

// The whole library once, to be narrowed per person by visibleFrom(). Split so
// a job covering many people reads bunny a single time.
export async function loadLibrary() {
  const [{ videos, truncated }, schedules, review] = await Promise.all([listAllVideos(), listSchedules(), loadReview()]);
  // 4 is bunny's "finished", the same test the homepage list uses.
  return { videos: videos.filter((v) => v.status === 4), truncated, schedules: schedules || {}, review };
}

export async function visibleFrom(library, ctx) {
  const access = await resolveAccess(ctx.email, { staff: ctx.staff });
  const granted = filterVideos(access, library.videos);
  const live = ctx.staff ? granted : filterScheduled(library.schedules, granted, Date.now(), access.groupIds);
  return live.map((video) => shape(video, library.schedules, library.review));
}

export async function visibleVideos(ctx) {
  const library = await loadLibrary();
  return { videos: await visibleFrom(library, ctx), truncated: library.truncated };
}

// For staff pickers: everything, as the library lists it.
export async function allVideos() {
  const library = await loadLibrary();
  return library.videos.map((video) => shape(video, library.schedules, library.review));
}

export const videoNotes = async (guid) => (await getVideoMeta(guid))?.notes || '';
// guid -> notes
export const allNotes = async () =>
  Object.fromEntries(Object.entries(await listVideoMeta()).map(([guid, meta]) => [guid, meta.notes || '']));
export const renameVideo = (guid, title) => updateVideoTitle(guid, title);
// [{ at, label }], seconds from the start.
export const chaptersOf = async (guid) =>
  ((await getVideoMeta(guid))?.chapters || []).map(({ seconds, label }) => ({ at: seconds, label }));
export const saveChapters = (guid, list) =>
  setVideoMeta(guid, { chaptersText: formatChaptersText(list.map(({ at, label }) => ({ seconds: at, label }))) });

// --- People and groups ------------------------------------------------------

export async function listGroups() {
  return (await listGroupRecords()).map(({ id, name, members }) => ({ id, name, members }));
}

export async function listViewers() {
  const [emails, lastSeen, groups] = await Promise.all([
    redis.smembers(k('approved_viewers')),
    redis.hgetall(k('viewer_last_seen')),
    listGroups(),
  ]);
  return (emails || [])
    .map(String)
    .sort()
    .map((email) => ({
      email,
      addedAt: null,
      lastSeen: lastSeen?.[email] ? new Date(Number(lastSeen[email])).toISOString() : null,
      groups: groups.filter((g) => g.members.includes(email)).map((g) => g.name),
    }));
}

// Approves plain viewers; -> how many were new. Written to the audit log.
export async function approveViewers(emails, actor) {
  const added = Number(await redis.sadd(k('approved_viewers'), ...emails));
  await logAudit(actor, 'viewer.add', emails.slice(0, 10).join(', '));
  return added;
}
// What was recorded about them first, as in api/admin/viewers.js. Never for
// staff: their access does not come from the viewer list.
export async function removeViewer(email, actor) {
  await forgetViewerData(email);
  await endAccess(email);
  await logAudit(actor, 'viewer.remove', email);
}

// Owners included.
export const moderatorEmails = () => emailsHoldingCapability('comments:manage');

// --- Progress, shares, audit ------------------------------------------------

// guid -> { seconds, duration, title, updatedAt }
export async function progressOf(email) {
  const raw = (await redis.hgetall(k(`progress:${email}`))) || {};
  const out = {};
  for (const [guid, entry] of Object.entries(raw)) {
    out[guid] = {
      seconds: Number(entry?.seconds) || 0,
      duration: Number(entry?.duration) || 0,
      title: entry?.title || '',
      updatedAt: entry?.at ? new Date(Number(entry.at)).toISOString() : null,
    };
  }
  return out;
}

const iso = (value) => {
  const at = new Date(typeof value === 'string' && /^\d+$/.test(value) ? Number(value) : value || NaN);
  return Number.isNaN(at.getTime()) ? null : at.toISOString();
};

export async function listShares() {
  const ids = ((await redis.smembers(k('active_shares'))) || []).map(String);
  return (await getShares(ids)).map((share) => ({
    videoId: share.videoId,
    email: share.email,
    createdAt: iso(share.createdAt),
    expiresAt: iso(share.expiresAt),
    status: share.revoked ? 'revoked' : isExpired(share) ? 'expired' : 'active',
  }));
}

export async function auditEntries() {
  return (await getAudit(1000)).map((entry) => ({ ...entry, at: iso(entry.at) }));
}
export const audit = (actor, action, detail) => logAudit(actor, action, detail);

// --- Transcripts ------------------------------------------------------------

export const transcriptLanguages = (guid) => getTranscriptLanguages(guid);
export const transcriptCues = (guid, lang = null) => getTranscript(guid, lang);

// Which languages a video has, and which the default track is in.
export const saveTranscriptLanguages = (guid, original, all) => setTranscriptLanguages(guid, original, all);

// Writes cues back to whichever track they came from. Throws when not stored.
export async function saveTranscriptCues(guid, lang, cues) {
  const { default: fallback } = await getTranscriptLanguages(guid);
  const result =
    !lang || lang === fallback
      ? await setTranscript(guid, cues)
      : await setTranscriptLanguage(guid, lang, cues);
  if (!result?.ok) throw new Error(result?.error || 'Could not store the transcript');
}

// --- Limits, mail, push, naming ---------------------------------------------

// This repo has fixed limiters rather than a configurable one, so the asked-for
// rate picks the nearer: 10 an hour for expensive work, 30 an hour for writing.
// Anything meant to run more often uses the flood guard (60 per 10 s). Fails open.
export const allowHourly = (bucket, email, perHour) =>
  perHour <= 10
    ? allowCostly(`${bucket}:${email}`)
    : perHour <= 60
      ? allowWriting(`${bucket}:${email}`)
      : allowOften(`${bucket}:${email}`);

export const mailEnabled = () => mailOn();
// { to, subject, html, text, headers } -> true when accepted.
export const sendMail = (message) => deliver(message);

// Best-effort; only devices that turned notifications on receive anything.
export async function sendPush(emails, { title, body, url }) {
  if (!emails.length) return;
  await sendToEmails(emails, { title, body, url });
}

export async function siteName() {
  return getSiteName();
}

export const appBaseUrl = () =>
  (process.env.APP_BASE_URL || process.env.AUTH0_BASE_URL || '').trim().replace(/\/+$/, '');
export const signingSecret = () => process.env.AUTH0_SECRET || '';

// The name other viewers see beside something this person wrote.
export async function sessionDisplayName(req, res, email) {
  try {
    return displayName((await getSession(req, res))?.user?.name || '', email);
  } catch {
    return displayName('', email);
  }
}
