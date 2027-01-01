// Where a video is watched. On its own so the browser can import it without
// pulling in lib/portal.js, which reaches Redis.
export const watchHref = (guid) => `/watch/video/${guid}`;
