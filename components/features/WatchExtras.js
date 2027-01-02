import { useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/router';
import Link from 'next/link';
import { clipLink, clipProblem, parseEnd } from '../../lib/features/clip';
import { fetchJson } from '../../lib/features/fetchJson';
import { onEnded, onTime, pausePlayer, seekPlayer } from '../../lib/features/playerEvents';
import { clock, parseClock } from '../../lib/features/util';
import { slicesBetween } from '../../lib/features/watched';
import { watchHref } from '../../lib/watchPath';
import Outline from './Outline';
import PlaylistMenu from './PlaylistMenu';
import Spoken from './Spoken';
import Together from './Together';
import WatchMore from './WatchMore';

const SEND_EVERY_MS = 15000;

// Tells the server which parts of the video have been played. Sends nothing
// until something new has been, and at most every 15 seconds.
function useWatchRecord(videoId) {
  useEffect(() => {
    const sent = new Set();
    let waiting = new Set();
    let last = null;
    let lastSent = 0;
    const flush = () => {
      if (!waiting.size) return;
      const slices = [...waiting];
      waiting = new Set();
      lastSent = Date.now();
      fetch('/api/watched', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ video: videoId, slices }),
        keepalive: true, // so the last part survives leaving the page
      })
        .then((res) => {
          if (!res.ok) throw new Error();
          slices.forEach((slice) => sent.add(slice));
        })
        .catch(() => slices.forEach((slice) => waiting.add(slice)));
    };
    const stopTime = onTime(({ videoId: id, seconds, duration }) => {
      if (id !== videoId) return;
      for (const slice of slicesBetween(last, seconds, duration)) if (!sent.has(slice)) waiting.add(slice);
      last = seconds;
      if (Date.now() - lastSent > SEND_EVERY_MS) flush();
    });
    const stopEnded = onEnded(flush);
    window.addEventListener('pagehide', flush);
    return () => {
      stopTime();
      stopEnded();
      window.removeEventListener('pagehide', flush);
      flush();
    };
  }, [videoId]);
}

function UpNext({ videoId }) {
  const [places, setPlaces] = useState([]);
  const [ended, setEnded] = useState(false);
  useEffect(() => {
    let cancelled = false;
    fetchJson(`/api/series?video=${encodeURIComponent(videoId)}`)
      .then((data) => {
        if (!cancelled) setPlaces(data.places || []);
      })
      .catch(() => {});
    const stop = onEnded(({ videoId: id }) => {
      if (id === videoId) setEnded(true);
    });
    return () => {
      cancelled = true;
      stop();
      setEnded(false);
      setPlaces([]);
    };
  }, [videoId]);
  return places.map((place) => (
    <section key={place.id} className={`card pt-card pt-upnext${ended && place.next ? ' pt-upnext-ready' : ''}`}>
      <p className="pt-muted">
        Part {place.number} of {place.total} in{' '}
        <Link href={`/series/${place.id}`} className="pt-link">
          {place.title}
        </Link>
      </p>
      {place.next ? (
        <div className="pt-row">
          <span className="pt-grow" aria-live="polite">
            {ended ? 'Finished. Up next: ' : 'Up next: '}
            <strong>{place.next.title}</strong>
          </span>
          {/* A full page load on purpose: each video's player address is
              signed when its page is asked for. */}
          <a href={watchHref(place.next.guid)} className={`btn btn-sm ${ended ? 'btn-primary' : 'btn-ghost'}`}>
            Play next
          </a>
        </div>
      ) : (
        <p>This is the last part.</p>
      )}
      {place.quiz ? (
        <p>
          <Link href={`/series/${place.id}#course`} className="pt-link">
            {place.quiz === 'passed' ? '✓ Quiz passed' : 'Take the quiz'}
          </Link>
        </p>
      ) : null}
    </section>
  ));
}

// Making a link to part of a video, and stopping at the end of one.
function Clip({ videoId }) {
  const router = useRouter();
  const startsAt = parseClock(typeof router.query.t === 'string' ? router.query.t : '') || 0;
  const endsAt = parseEnd(router.query.end, startsAt);
  const [stopped, setStopped] = useState(false);
  const stoppedRef = useRef(false);
  const now = useRef({ seconds: 0, duration: 0 });
  const [start, setStart] = useState('');
  const [end, setEnd] = useState('');
  const [message, setMessage] = useState('');

  useEffect(() => {
    stoppedRef.current = false;
    let reached = false;
    return onTime(({ videoId: id, seconds, duration }) => {
      if (id !== videoId) return;
      now.current = { seconds, duration };
      if (endsAt === null || stoppedRef.current) return;
      // Only once playback has been inside the clip: a player that reports a
      // remembered position first must not be stopped for being past the end.
      if (seconds < endsAt) reached = reached || seconds >= startsAt - 1;
      else if (reached) {
        stoppedRef.current = true;
        setStopped(true);
        pausePlayer();
      }
    });
  }, [videoId, startsAt, endsAt]);

  const copy = async () => {
    const from = parseClock(start);
    const to = parseClock(end);
    const problem = clipProblem(from, to, now.current.duration);
    if (problem) return setMessage(problem);
    const link = clipLink(window.location.href, from, to);
    try {
      await navigator.clipboard.writeText(link);
      return setMessage('Link copied');
    } catch {
      return setMessage(link); // no clipboard here, so show it to copy by hand
    }
  };

  return (
    <>
      {endsAt !== null ? (
        <div className="card pt-card pt-row" role="status">
          <span className="pt-grow">
            {stopped ? 'That is the end of the clip.' : `Clip: ${clock(startsAt)} to ${clock(endsAt)}`}
          </span>
          {stopped ? (
            <>
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                onClick={() => {
                  stoppedRef.current = false;
                  setStopped(false);
                  seekPlayer(startsAt);
                }}
              >
                Play clip again
              </button>
              <button type="button" className="btn btn-primary btn-sm" onClick={() => seekPlayer(endsAt)}>
                Keep watching
              </button>
            </>
          ) : null}
        </div>
      ) : null}
      <details className="card pt-card">
        <summary>Share a clip</summary>
        <div className="pt-row pt-gap">
          {[
            ['Start', start, setStart],
            ['End', end, setEnd],
          ].map(([label, value, set]) => (
            <span key={label} className="pt-row">
              <label className="pt-field">
                {label}
                <input
                  className="input pt-time"
                  value={value}
                  placeholder="12:10"
                  inputMode="numeric"
                  onChange={(e) => set(e.target.value)}
                />
              </label>
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                aria-label={`Set ${label.toLowerCase()} to where the video is now`}
                onClick={() => set(clock(now.current.seconds))}
              >
                Use now
              </button>
            </span>
          ))}
          <button type="button" className="btn btn-primary btn-sm" onClick={copy}>
            Copy clip link
          </button>
        </div>
        <p className="pt-muted" role="status">
          {message || 'The link plays just this part, for people who can already watch the video.'}
        </p>
      </details>
    </>
  );
}

function MyNotes({ videoId }) {
  const [notes, setNotes] = useState(null);
  const [draft, setDraft] = useState('');
  const [at, setAt] = useState(null); // where the video was when typing began
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const now = useRef(0);

  useEffect(
    () =>
      onTime(({ videoId: id, seconds }) => {
        if (id === videoId) now.current = seconds;
      }),
    [videoId]
  );

  const load = () =>
    fetchJson(`/api/my-notes?video=${encodeURIComponent(videoId)}`)
      .then((data) => setNotes(data.notes))
      .catch((err) => setError(err.message));

  const write = (value) => {
    setDraft(value);
    if (at === null && value.trim()) setAt(Math.floor(now.current));
    if (!value.trim()) setAt(null);
  };

  const save = async (event) => {
    event.preventDefault();
    setBusy(true);
    setError('');
    try {
      const { note } = await fetchJson('/api/my-notes', {
        method: 'POST',
        body: { video: videoId, at: at ?? 0, text: draft },
      });
      setNotes((list) => [...(list || []), note].sort((a, b) => a.at - b.at));
      setDraft('');
      setAt(null);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  const remove = async (note) => {
    setError('');
    try {
      await fetchJson(`/api/my-notes?${new URLSearchParams({ video: videoId, id: note.id })}`, { method: 'DELETE' });
      setNotes((list) => list.filter((n) => n.id !== note.id));
    } catch (err) {
      setError(err.message);
    }
  };

  return (
    <details
      className="card pt-card"
      onToggle={(event) => {
        if (event.currentTarget.open && notes === null) load();
      }}
    >
      <summary>My notes</summary>
      <p className="pt-muted">
        Only you can see these. <Link href="/my-notes" className="pt-link">All my notes</Link>
      </p>
      {notes === null && !error ? <p className="pt-muted">Loading…</p> : null}
      {notes?.length ? (
        <ul className="pt-list">
          {notes.map((note) => (
            <li key={note.id} className="pt-note">
              <button type="button" className="pt-at" onClick={() => seekPlayer(note.at)}>
                {clock(note.at)}
              </button>
              <span className="pt-text">{note.text}</span>
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                aria-label={`Delete the note at ${clock(note.at)}`}
                onClick={() => remove(note)}
              >
                Delete
              </button>
            </li>
          ))}
        </ul>
      ) : null}
      <form onSubmit={save}>
        <label className="pt-field">
          {at === null ? 'Add a note where the video is now' : `Note at ${clock(at)}`}
          <textarea
            className="input pt-textarea"
            rows={2}
            maxLength={1000}
            value={draft}
            onChange={(e) => write(e.target.value)}
          />
        </label>
        <button type="submit" className="btn btn-primary btn-sm" disabled={busy || !draft.trim()}>
          {busy ? 'Saving…' : 'Save note'}
        </button>
      </form>
      {error ? <p className="pt-error">{error}</p> : null}
    </details>
  );
}

// Everything under the player on a signed-in watch page. Keyed by the video, so
// moving to another starts each part afresh.
export default function WatchExtras({ videoId }) {
  return <Extras key={videoId} videoId={videoId} />;
}

function Extras({ videoId }) {
  useWatchRecord(videoId);
  const { together } = useRouter().query;
  return (
    <div className="pt-stack">
      {typeof together === 'string' && together ? <Together videoId={videoId} groupId={together} /> : null}
      <Spoken videoId={videoId} />
      <Outline videoId={videoId} />
      <UpNext videoId={videoId} />
      <PlaylistMenu videoId={videoId} />
      <WatchMore videoId={videoId} />
      <Clip videoId={videoId} />
      <MyNotes videoId={videoId} />
    </div>
  );
}
