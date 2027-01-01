// Links to part of a video: ?t=730&end=870. Pure; safe in the browser.
import { parseClock } from './util';

export function parseEnd(raw, start = 0) {
  const end = typeof raw === 'string' ? parseClock(raw) : null;
  return end !== null && end > (start || 0) ? end : null;
}

// The current page's address for a clip. Whatever else is in the address
// stays; an old ?t= or ?end= is replaced.
export function clipLink(href, start, end) {
  const url = new URL(href);
  url.searchParams.set('t', String(Math.floor(start)));
  url.searchParams.set('end', String(Math.floor(end)));
  url.hash = '';
  return url.toString();
}

export function clipProblem(start, end, duration = 0) {
  if (start === null || end === null) return 'Use a time like 12:10';
  if (end <= start) return 'The clip must end after it starts';
  if (duration > 0 && start >= duration) return 'That is past the end of the video';
  return '';
}
