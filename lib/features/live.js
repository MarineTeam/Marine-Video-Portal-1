// Live events. Pure; safe in the browser.
//
// The stream itself runs on whichever service the admin uses. This holds when
// it is, who it is for, and that service's embed address. What it does NOT do
// is make the stream private: anyone who obtains the address can watch as far
// as the service allows, which is why the address is handed out only to the
// people the event is for and only around the time it is on — and why the
// admin form says to use an unlisted or domain-restricted stream.
import { cleanBlock, cleanGroupIds, cleanLine, isGuid, isId, parseRecord } from './util';

export const MAX_EVENTS = 100;
// The player opens this long before the start, for people arriving early.
export const OPENS_BEFORE_MS = 15 * 60 * 1000;
// An event with no end time is treated as over after this.
const DEFAULT_LENGTH_MS = 6 * 3600 * 1000;

const YOUTUBE = new Set(['youtube.com', 'www.youtube.com', 'm.youtube.com', 'www.youtube-nocookie.com']);
const VIDEO_ID = /^[A-Za-z0-9_-]{6,20}$/;

// Turns what an admin pastes into an address to frame, or null. Only known
// services: this ends up in an iframe on a signed-in page.
export function embedAddress(raw) {
  let url;
  try {
    url = new URL(String(raw || '').trim());
  } catch {
    return null;
  }
  if (url.protocol !== 'https:' || url.username || url.password || url.port) return null;
  const host = url.hostname.toLowerCase();
  const path = url.pathname.split('/').filter(Boolean);

  if (host === 'youtu.be' || YOUTUBE.has(host)) {
    let id = null;
    if (host === 'youtu.be') id = path[0];
    else if (path[0] === 'watch') id = url.searchParams.get('v');
    else if (['live', 'embed'].includes(path[0])) id = path[1];
    return VIDEO_ID.test(id || '') ? `https://www.youtube-nocookie.com/embed/${id}` : null;
  }
  if (host === 'vimeo.com') {
    if (path[0] === 'event' && /^\d+$/.test(path[1] || '')) {
      // An unlisted event carries its key as a third part.
      const key = /^[0-9a-f]+$/i.test(path[2] || '') ? `/${path[2]}` : '';
      return `https://vimeo.com/event/${path[1]}/embed${key}`;
    }
    if (/^\d+$/.test(path[0] || '')) {
      const key = /^[0-9a-f]+$/i.test(path[1] || '') ? `?h=${path[1]}` : '';
      return `https://player.vimeo.com/video/${path[0]}${key}`;
    }
    return null;
  }
  if (host === 'player.vimeo.com' && path[0] === 'video' && /^\d+$/.test(path[1] || '')) return url.toString();
  if (host === 'iframe.mediadelivery.net' && path[0] === 'embed' && path.length === 3) return url.toString();
  if (host.endsWith('.cloudflarestream.com') && path[1] === 'iframe') return url.toString();
  return null;
}

function instant(value) {
  const at = typeof value === 'string' && value ? Date.parse(value) : NaN;
  return Number.isFinite(at) ? new Date(at).toISOString() : null;
}

// -> { ok, event } or { ok: false, error }
export function cleanEvent(input) {
  const title = cleanLine(input?.title, 120);
  if (!title) return { ok: false, error: 'Give the event a title' };
  const startsAt = instant(input?.startsAt);
  if (!startsAt) return { ok: false, error: 'Choose when it starts' };
  const endsAt = instant(input?.endsAt);
  if (input?.endsAt && !endsAt) return { ok: false, error: 'That end time is not a time' };
  if (endsAt && endsAt <= startsAt) return { ok: false, error: 'It must end after it starts' };
  const embedUrl = embedAddress(input?.embedUrl);
  if (!embedUrl) {
    return { ok: false, error: 'Paste a YouTube, Vimeo, Cloudflare Stream or bunny.net embed address' };
  }
  return {
    ok: true,
    event: {
      title,
      description: cleanBlock(input?.description, 1000),
      startsAt,
      endsAt,
      embedUrl,
      groupIds: cleanGroupIds(input?.groupIds),
      chat: input?.chat === true,
      recordingId: isGuid(input?.recordingId) ? input.recordingId : null,
    },
  };
}

export function parseEvent(raw) {
  const value = parseRecord(raw);
  if (!isId(value?.id)) return null;
  const cleaned = cleanEvent(value);
  return cleaned.ok ? { id: value.id, ...cleaned.event } : null;
}

export function phaseOf(event, now = Date.now()) {
  const start = Date.parse(event.startsAt);
  const end = event.endsAt ? Date.parse(event.endsAt) : start + DEFAULT_LENGTH_MS;
  if (now >= end) return 'over';
  if (now >= start) return 'on';
  return now >= start - OPENS_BEFORE_MS ? 'soon' : 'upcoming';
}

// The chat is open when the player is.
export const chatOpen = (event, now = Date.now()) => ['soon', 'on'].includes(phaseOf(event, now));

// No groups means everyone approved. Staff see every event.
export const isFor = (event, { staff, groupIds }) =>
  staff || !event.groupIds.length || event.groupIds.some((id) => groupIds.includes(id));

// What one viewer is told. The embed address only once the doors are open.
export function eventView(event, now = Date.now()) {
  const phase = phaseOf(event, now);
  return {
    id: event.id,
    title: event.title,
    description: event.description,
    startsAt: event.startsAt,
    endsAt: event.endsAt,
    phase,
    embedUrl: phase === 'on' || phase === 'soon' ? event.embedUrl : null,
    chat: event.chat && chatOpen(event, now),
  };
}
