// How much of a video someone has actually played. Pure; safe in the browser.
//
// A video is cut into 20 equal slices and a viewer's record is one number with
// a bit per slice. That is what resume position cannot say: a viewer who jumps
// to the last minute has a position near the end and two slices played.
//
// It is reported BY the browser, like resume position always was, so it is an
// honest viewer's record and not proof against someone who forges requests.
export const SLICES = 20;

// Finished means 18 of 20, so skipping the closing credits still counts.
export const SLICES_TO_FINISH = 18;

export function sliceAt(seconds, duration) {
  const s = Number(seconds);
  const d = Number(duration);
  if (!(d > 0) || !(s >= 0)) return null;
  return Math.min(SLICES - 1, Math.floor((s / d) * SLICES));
}

// The slices covered by ordinary playback from one position report to the next.
// A jump (backwards, or further than playback could have gone) covers nothing.
export function slicesBetween(from, to, duration, maxGap = 12) {
  const last = sliceAt(to, duration);
  if (last === null || from === null || from === undefined) return [];
  const step = to - from;
  if (!(step > 0) || step > maxGap) return [];
  const first = sliceAt(from, duration);
  return Array.from({ length: last - first + 1 }, (_, i) => first + i);
}

export function cleanSlices(raw) {
  return [
    ...new Set((Array.isArray(raw) ? raw : []).filter((n) => Number.isInteger(n) && n >= 0 && n < SLICES)),
  ].sort((a, b) => a - b);
}

export const maskOf = (slices) => slices.reduce((mask, slice) => mask | (1 << slice), 0);

export function slicesIn(mask) {
  let count = 0;
  for (let rest = Number(mask) >>> 0; rest; rest &= rest - 1) count += 1;
  return Math.min(count, SLICES);
}

export const percentPlayed = (mask) => Math.round((slicesIn(mask) / SLICES) * 100);

// Finished by what was played. A resume position at the end counts only when no
// slice was ever recorded: that is someone who watched before slices existed,
// while with slices it is someone who jumped to the end.
export function isFinished(mask, progress) {
  if (slicesIn(mask) > 0) return slicesIn(mask) >= SLICES_TO_FINISH;
  return Boolean(progress?.duration > 0 && progress.seconds >= progress.duration * 0.95);
}

export const isStarted = (mask, progress) => slicesIn(mask) > 0 || (progress?.seconds || 0) > 10;
