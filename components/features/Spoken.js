import { useEffect, useRef, useState } from 'react';
import { fetchJson } from '../../lib/features/fetchJson';
import { mutePlayer, onTime, pausePlayer } from '../../lib/features/playerEvents';

const DRIFT = 1.5; // seconds apart before the voice is moved
const STILL_MS = 1500; // without news of playback, the video is taken to be paused

// A talk in another language: with the picture, its own sound off, or alone.
export default function Spoken({ videoId }) {
  const [voices, setVoices] = useState([]);
  const [lang, setLang] = useState('');
  const [alone, setAlone] = useState(false);
  const [error, setError] = useState('');
  const audio = useRef(null);
  const at = useRef(0);
  useEffect(() => {
    let cancelled = false;
    fetchJson(`/api/voice?video=${encodeURIComponent(videoId)}`)
      .then((data) => {
        if (!cancelled) setVoices(data.voices);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [videoId]);
  useEffect(() => {
    if (!lang || alone) return undefined;
    let still;
    const stop = onTime(({ videoId: id, seconds }) => {
      const player = audio.current;
      if (id !== videoId || !player) return;
      at.current = seconds;
      if (Math.abs(player.currentTime - seconds) > DRIFT) player.currentTime = seconds;
      if (player.paused) player.play().catch(() => setError('Press the language again to hear it.'));
      clearTimeout(still);
      still = setTimeout(() => player.pause(), STILL_MS);
    });
    return () => {
      stop();
      clearTimeout(still);
    };
  }, [lang, alone, videoId]);
  useEffect(() => onTime(({ videoId: id, seconds }) => {
    if (id === videoId) at.current = seconds;
  }), [videoId]);
  if (!voices.length) return null;
  const choose = (voice) => {
    const player = audio.current;
    setError('');
    setAlone(false);
    if (!voice || voice.lang === lang) {
      player.pause();
      setLang('');
      mutePlayer(false);
      return;
    }
    setLang(voice.lang);
    mutePlayer(true);
    player.src = voice.url;
    player.currentTime = at.current;
    // Started from this press, which is what a browser asks for before it lets
    // a page make sound later on.
    player.play().catch(() => {});
  };
  const listenAlone = () => {
    setAlone(true);
    pausePlayer();
    audio.current.play().catch(() => {});
  };
  return (
    <section className="card pt-card">
      <h2 className="pt-title">Listen in another language</h2>
      <div className="pt-row" role="group" aria-label="Language of the sound">
        <button type="button" className="btn btn-ghost btn-sm" aria-pressed={!lang} onClick={() => choose(null)}>
          Original
        </button>
        {voices.map((voice) => (
          <button key={voice.lang} type="button" className="btn btn-ghost btn-sm" aria-pressed={lang === voice.lang} lang={voice.lang} translate="no" onClick={() => choose(voice)}>
            {voice.name}
          </button>
        ))}
        {lang && !alone ? (
          <button type="button" className="btn btn-ghost btn-sm" onClick={listenAlone}>
            Without the picture
          </button>
        ) : null}
      </div>
      <audio ref={audio} className="pt-audio" controls={alone} hidden={!alone} preload="none" aria-label="Spoken translation" />
      {lang ? <p className="pt-muted">A computer voice, reading a translation. {alone ? null : <span>Play the video to hear it.</span>}</p> : null}
      {error ? <p className="pt-error">{error}</p> : null}
    </section>
  );
}
