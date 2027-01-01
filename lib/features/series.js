// Series: videos in a set order. Pure; safe in the browser.
import { cleanBlock, cleanGuids, cleanLine, isId, parseRecord } from './util';

export const MAX_SERIES = 200;
export const MAX_SERIES_VIDEOS = 200;
export const MAX_TITLE = 120;
export const MAX_DESCRIPTION = 1000;

// -> { ok, series } or { ok: false, error }
export function cleanSeries(input) {
  const title = cleanLine(input?.title, MAX_TITLE);
  if (!title) return { ok: false, error: 'Give the series a title' };
  const videoIds = cleanGuids(input?.videoIds, MAX_SERIES_VIDEOS);
  if (!videoIds.length) return { ok: false, error: 'Add at least one video' };
  return { ok: true, series: { title, description: cleanBlock(input?.description, MAX_DESCRIPTION), videoIds } };
}

export function parseSeries(raw) {
  const value = parseRecord(raw);
  if (!isId(value?.id)) return null;
  const cleaned = cleanSeries(value);
  // A series whose videos were all deleted is kept, empty, so an admin can
  // still find it; viewers are shown only series with something in them.
  const title = cleanLine(value.title, MAX_TITLE);
  if (!title) return null;
  return {
    id: value.id,
    createdAt: value.createdAt || null,
    ...(cleaned.ok ? cleaned.series : { title, description: '', videoIds: [] }),
  };
}

// What one viewer sees: only the videos they may watch, in series order. The
// numbering is over those, so a hidden video is not announced by a gap.
export function seriesFor(series, visibleByGuid, finished = () => false) {
  const videos = series.videoIds
    .map((guid) => visibleByGuid.get(guid))
    .filter(Boolean)
    .map((video, index) => ({
      guid: video.guid,
      title: video.title,
      length: video.length,
      thumbnail: video.thumbnail,
      number: index + 1,
      finished: Boolean(finished(video.guid)),
    }));
  if (!videos.length) return null;
  return {
    id: series.id,
    title: series.title,
    description: series.description,
    videos,
    finishedCount: videos.filter((v) => v.finished).length,
    // Where 'Continue' goes: the first one not finished.
    nextUp: videos.find((v) => !v.finished)?.guid || null,
  };
}

// Where a video sits in a series a viewer sees, or null.
export function placeIn(shown, guid) {
  const index = shown.videos.findIndex((v) => v.guid === guid);
  if (index < 0) return null;
  return {
    id: shown.id,
    title: shown.title,
    number: index + 1,
    total: shown.videos.length,
    finishedCount: shown.finishedCount,
    previous: shown.videos[index - 1] || null,
    next: shown.videos[index + 1] || null,
  };
}
