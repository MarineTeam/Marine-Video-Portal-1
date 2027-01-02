// Whether a video has been published, and to whom. Pure.
//
//   review   hash
//     periods      JSON [[from, to]]   when "new videos start hidden" was on,
//                                      `to` null while it still is
//     guard        '1' once anything here has been used
//     <video id>   JSON { state: 'hidden' | 'groups' | 'all', groups?, at, by }
//
// Hidden by DEFAULT during a period: a video uploaded then is hidden because
// nobody has published it, wherever it came from — the admin page, bunny's own
// dashboard, an event's recording, another portal. Nothing has to notice it
// arriving. Turning the setting off ends the period and publishes nothing.
//
// 'groups' is the whole answer for that video: those groups see it and nobody
// else, whatever else their group may or may not open.
import { parseRecord } from './util';

// An import on its way still has its own id at the end of its title
// (imports.js), and so has not been given to anyone yet.
const ON_ITS_WAY = / \[i[0-9a-z]{6,24}\]$/;

export function parseReview(raw) {
  const { periods, guard, ...rest } = raw || {};
  const list = parseRecord(periods);
  const entries = {};
  for (const [guid, value] of Object.entries(rest)) {
    const entry = parseRecord(value);
    if (!['hidden', 'groups', 'all'].includes(entry?.state)) continue;
    entries[guid] = { ...entry, groups: Array.isArray(entry.groups) ? entry.groups.map(String) : [] };
  }
  return {
    periods: (Array.isArray(list) ? list : []).filter((p) => Array.isArray(p) && Number.isFinite(p[0])),
    entries,
    // Nothing set up: callers skip the whole question.
    active: Boolean(guard || periods || Object.keys(entries).length),
  };
}

// Given instead of a review that could not be read: everything is hidden.
export const UNREADABLE = Object.freeze({ unreadable: true, active: true, periods: [], entries: {} });

export const isOn = (review) => review.periods.some(([, to]) => to === null);

// bunny writes its times in UTC without saying so.
function uploadedAt(video) {
  const text = video?.dateUploaded;
  if (!text) return NaN;
  return Date.parse(/(z|[+-]\d\d:?\d\d)$/i.test(text) ? text : `${text}Z`);
}

// For one video: false (no), true (yes, as a member of one of its groups), or
// null (published: the portal's other rules decide).
export function decide(review, video, groupIds = []) {
  if (!review?.active) return null;
  if (review.unreadable || !video?.guid) return false;
  const entry = Object.hasOwn(review.entries, video.guid) ? review.entries[video.guid] : null;
  if (entry?.state === 'groups') return entry.groups.some((id) => groupIds.map(String).includes(id));
  if (entry) return entry.state === 'all' ? null : false;
  if (ON_ITS_WAY.test(video.title || '')) return false;
  const at = uploadedAt(video);
  return review.periods.some(([from, to]) => !(at < from) && !(to !== null && at >= to)) ? false : null;
}

export const isWaiting = (review, video) => {
  const entry = review.entries[video.guid];
  return entry ? entry.state === 'hidden' : decide(review, video) === false;
};

// For the "new video" notification each portal sends by itself. A video someone
// published is announced, or not, when they publish it.
export const mayAnnounce = (review, video) =>
  decide(review, video) === null && !Object.hasOwn(review.entries, video.guid);

// Reads the hash with `read`. A failed read uses the last answer this process
// had, and with none hides everything: a video nobody has approved must not
// appear because Redis blinked.
export function reviewReader(read) {
  let last = null;
  return async () => {
    try {
      last = parseReview(await read());
      return last;
    } catch (err) {
      console.error('Could not read which videos are published:', err);
      return last || UNREADABLE;
    }
  };
}
