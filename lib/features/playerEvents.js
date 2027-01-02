// How the parts of a watch page talk to the player without knowing it.
//
// The player announces where playback is; anything may ask it to seek or pause.
// Window events rather than props: the components listening are the same code in
// portals whose players are built differently. Browser only.
const TIME = 'portal:time';
const ENDED = 'portal:ended';
const SEEK = 'portal:seek';
const PAUSE = 'portal:pause';
const MUTE = 'portal:mute';

const send = (type, detail) => window.dispatchEvent(new CustomEvent(type, { detail }));
function listen(type, handler) {
  const wrapped = (event) => handler(event.detail || {});
  window.addEventListener(type, wrapped);
  return () => window.removeEventListener(type, wrapped);
}

// Called by the player.
export const announceTime = (videoId, seconds, duration) =>
  send(TIME, { videoId, seconds: Number(seconds) || 0, duration: Number(duration) || 0 });
export const announceEnded = (videoId) => send(ENDED, { videoId });

// Connects a player.js player to requests. Returns a function that disconnects.
export function obey(player) {
  const quietly = (act) => {
    try {
      act();
    } catch {
      // A request the embed refuses leaves playback as it was.
    }
  };
  const stops = [
    listen(SEEK, ({ seconds }) =>
      quietly(() => {
        player.setCurrentTime(Math.max(0, Math.floor(Number(seconds) || 0)));
        player.play();
      })
    ),
    listen(PAUSE, () => quietly(() => player.pause())),
    listen(MUTE, ({ on }) => quietly(() => (on ? player.mute() : player.unmute()))),
  ];
  return () => stops.forEach((stop) => stop());
}

// Called by everything else.
export const onTime = (handler) => listen(TIME, handler);
export const onEnded = (handler) => listen(ENDED, handler);
export const seekPlayer = (seconds) => send(SEEK, { seconds });
export const pausePlayer = () => send(PAUSE, {});
export const mutePlayer = (on) => send(MUTE, { on });
