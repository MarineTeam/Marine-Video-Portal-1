import { useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/router';
import Link from 'next/link';
import { fetchJson } from '../../lib/features/fetchJson';
import { announceTime, onTime, pausePlayer } from '../../lib/features/playerEvents';
import { removeSaved, saveForOffline, savedItem } from '../../lib/features/offline';
import HandoutList from './HandoutList';

// Plays the sound alone, in the browser's own audio player, which goes on with
// the screen off and answers to the lock screen's buttons.
function Listen({ videoId, title, thumbnail }) {
  const [source, setSource] = useState(null);
  const [error, setError] = useState('');
  const audio = useRef(null);
  const at = useRef(0);
  useEffect(
    () =>
      onTime(({ videoId: id, seconds }) => {
        if (id === videoId) at.current = seconds;
      }),
    [videoId]
  );
  const start = async () => {
    setError('');
    try {
      setSource(await fetchJson(`/api/media?${new URLSearchParams({ video: videoId, for: 'listen' })}`));
      pausePlayer();
    } catch (err) {
      setError(err.message);
    }
  };
  const ready = () => {
    audio.current.currentTime = at.current;
    audio.current.play().catch(() => {}); // the browser may want another press
    if (!('mediaSession' in navigator)) return;
    navigator.mediaSession.metadata = new MediaMetadata({ title, artwork: thumbnail ? [{ src: thumbnail }] : [] });
    const skip = (by) => () => {
      audio.current.currentTime = Math.max(0, audio.current.currentTime + by);
    };
    navigator.mediaSession.setActionHandler('seekbackward', skip(-15));
    navigator.mediaSession.setActionHandler('seekforward', skip(30));
  };
  return (
    <div>
      {source ? (
        <audio
          ref={audio}
          className="pt-audio"
          controls
          src={source.url}
          aria-label="Audio only"
          onLoadedMetadata={ready}
          // The notes and the record of what was played go by this.
          onTimeUpdate={(e) => announceTime(videoId, e.currentTarget.currentTime, e.currentTarget.duration)}
          onError={() => setError('The audio could not be played.')}
        />
      ) : (
        <button type="button" className="btn btn-ghost btn-sm" onClick={start}>
          Listen only
        </button>
      )}
      {error ? <p className="pt-error">{error}</p> : null}
    </div>
  );
}

function SaveOffline({ videoId }) {
  const [state, setState] = useState('');
  const [progress, setProgress] = useState('');
  const [error, setError] = useState('');
  useEffect(() => {
    savedItem(videoId)
      .then((item) => setState(item ? 'saved' : 'none'))
      .catch(() => {}); // no storage in this browser: nothing is offered
  }, [videoId]);
  if (!state) return null;
  const save = async () => {
    setError('');
    setState('saving');
    try {
      const media = await fetchJson(`/api/media?${new URLSearchParams({ video: videoId, for: 'download' })}`);
      await saveForOffline({ guid: videoId, ...media }, (size, total) =>
        setProgress(total ? `${Math.floor((size / total) * 100)}%` : `${Math.round(size / 1048576)} MB`)
      );
      setState('saved');
    } catch (err) {
      setState('none');
      setError(err.name === 'QuotaExceededError' ? 'There is not enough room on this device.' : err.message);
    }
  };
  return (
    <div>
      {state === 'saved' ? (
        <span className="pt-row">
          <Link href="/downloads" className="pt-link">
            Saved on this device
          </Link>
          <button type="button" className="btn btn-ghost btn-sm" onClick={() => removeSaved(videoId).then(() => setState('none'))}>
            Remove
          </button>
        </span>
      ) : (
        <button type="button" className="btn btn-ghost btn-sm" disabled={state === 'saving'} onClick={save}>
          {state === 'saving' ? `Saving… ${progress}` : 'Save for offline'}
        </button>
      )}
      {error ? <p className="pt-error">{error}</p> : null}
    </div>
  );
}

// Opened from the big-screen page (?tv=1): the player fills the screen, and
// Back or Escape returns. The player itself is the ordinary one, with its
// watermark and its record of what was played.
function useBigScreen() {
  const router = useRouter();
  const on = router.query.tv === '1';
  useEffect(() => {
    if (!on) return undefined;
    const frame = document.querySelector('main iframe')?.parentElement;
    frame?.classList.add('pt-tv-player');
    frame?.querySelector('iframe').focus();
    const back = (event) => {
      if (['Escape', 'GoBack', 'BrowserBack'].includes(event.key)) router.push('/tv');
    };
    window.addEventListener('keydown', back);
    return () => {
      frame?.classList.remove('pt-tv-player');
      window.removeEventListener('keydown', back);
    };
  }, [on, router]);
}

// The summary, tags, handouts and audio under the player.
export default function WatchMore({ videoId }) {
  const [more, setMore] = useState(null);
  useBigScreen();
  useEffect(() => {
    let cancelled = false;
    fetchJson(`/api/watch-extras?video=${encodeURIComponent(videoId)}`)
      .then((data) => {
        if (!cancelled) setMore(data);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [videoId]);
  if (!more) return null;
  return (
    <>
      {more.listen || more.downloads !== 'off' ? (
        <div className="pt-row">
          {more.listen ? <Listen videoId={videoId} title={more.title} thumbnail={more.thumbnail} /> : null}
          {more.downloads !== 'off' ? <SaveOffline videoId={videoId} /> : null}
        </div>
      ) : null}
      {more.speakers.length || more.topics.length ? (
        <nav className="pt-row" aria-label="Speakers and topics" translate="no">
          {more.speakers.map((name) => (
            <Link key={name} href={`/speakers/${encodeURIComponent(name)}`} className="pt-chip">
              {name}
            </Link>
          ))}
          {more.topics.map((name) => (
            <Link key={name} href={`/browse?topic=${encodeURIComponent(name)}`} className="pt-chip">
              {name}
            </Link>
          ))}
        </nav>
      ) : null}
      {more.summary ? (
        <details className="card pt-card" open={more.summary.length < 600}>
          <summary>Summary</summary>
          <p className="pt-text">{more.summary}</p>
        </details>
      ) : null}
      <HandoutList handouts={more.handouts} />
    </>
  );
}
