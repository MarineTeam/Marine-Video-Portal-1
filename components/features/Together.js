import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { fetchJson } from '../../lib/features/fetchJson';
import { onTime, pausePlayer, seekPlayer } from '../../lib/features/playerEvents';
import { watchHref } from '../../lib/watchPath';
import LiveChat from './LiveChat';

const EVERY_MS = 5000;
const TOO_FAR = 4; // seconds apart before the player is moved
const roomUrl = (groupId, here) => `/api/together?${new URLSearchParams({ group: groupId, ...(here ? { here: '1' } : {}) })}`;
export const togetherHref = (guid, groupId) => `${watchHref(guid)}?together=${encodeURIComponent(groupId)}`;

// Keeps this player with the group's. Whoever leads has their own player read
// out every few seconds; everyone else's is moved to match. A browser lets a
// page start playback only after the person has, so nothing is touched until
// they have pressed play once.
function useRoom(videoId, groupId) {
  const [room, setRoom] = useState(undefined);
  const [started, setStarted] = useState(false);
  const mine = useRef({ seconds: 0, at: 0 });
  const following = useRef(true);
  const [follow, setFollow] = useState(true);
  const roomRef = useRef(undefined);

  useEffect(
    () =>
      onTime(({ videoId: id, seconds }) => {
        if (id !== videoId) return;
        // A seek while paused also reports a time; only moving forward is playing.
        const moved = seconds - mine.current.seconds;
        mine.current = { seconds, at: moved > 0 && moved < 3 ? Date.now() : mine.current.at };
        if (mine.current.at) setStarted(true);
      }),
    [videoId]
  );

  useEffect(() => {
    let cancelled = false;
    const set = (next) => {
      if (cancelled) return;
      roomRef.current = next;
      setRoom(next);
    };
    const tick = async () => {
      const playing = Date.now() - mine.current.at < 2000;
      if (roomRef.current?.leading) {
        await fetchJson('/api/together', { method: 'POST', body: { group: groupId, playing, seconds: mine.current.seconds } }).catch(() => {});
      }
      let next;
      try {
        next = (await fetchJson(roomUrl(groupId, true))).room;
      } catch {
        return; // the next one may get through
      }
      set(next);
      if (cancelled || !next || next.leading || next.video !== videoId || !following.current || !mine.current.at) return;
      if (next.playing && (!playing || Math.abs(next.seconds - mine.current.seconds) > TOO_FAR)) seekPlayer(next.seconds + 1);
      if (!next.playing && playing) pausePlayer();
    };
    let timer;
    const loop = async () => {
      await tick();
      // Nobody to keep up with once it is over.
      if (!cancelled && roomRef.current !== null) timer = setTimeout(loop, EVERY_MS);
    };
    loop();
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [videoId, groupId]);
  return {
    room,
    started,
    follow,
    change: (next) => {
      roomRef.current = next;
      setRoom(next);
    },
    keepUp: (on) => {
      following.current = on;
      setFollow(on);
    },
  };
}

export default function Together({ videoId, groupId }) {
  const { room, change, started, follow, keepUp } = useRoom(videoId, groupId);
  const [error, setError] = useState('');
  if (room === undefined) return null;
  const act = async (work) => {
    setError('');
    try {
      await work();
    } catch (err) {
      setError(err.message);
    }
  };
  const take = () => act(async () => change((await fetchJson('/api/together', { method: 'POST', body: { group: groupId, take: true } })).room));
  const end = () =>
    act(async () => {
      await fetchJson(roomUrl(groupId), { method: 'DELETE' });
      change(null);
    });
  if (!room) return <p className="card pt-card">Your group is no longer watching together.</p>;
  if (room.hidden) return <p className="card pt-card">Your group is watching something you cannot open.</p>;
  if (room.video !== videoId) {
    return (
      <p className="card pt-card">
        <span>Your group is watching</span>{' '}
        {/* A full page load on purpose: see UpNext. */}
        <a href={togetherHref(room.video, groupId)} className="pt-link" translate="no">
          {room.title}
        </a>
      </p>
    );
  }
  return (
    <section className="card pt-card">
      <h2 className="pt-title">Watching together</h2>
      <p role="status">
        {room.leading ? (
          'You are leading: play, pause and skip, and everyone follows.'
        ) : (
          <>
            <strong translate="no">{room.hostName}</strong> <span>{room.playing ? 'is leading.' : 'is leading, and it is paused.'}</span>{' '}
            {started ? null : <strong>Press play once to join in.</strong>}
          </>
        )}
      </p>
      <p className="pt-muted">
        <span>Here now:</span> <span translate="no">{(room.here || []).join(', ')}</span>
      </p>
      <div className="pt-row">
        {room.leading ? null : (
          <label className="pt-check">
            <input type="checkbox" checked={follow} onChange={(e) => keepUp(e.target.checked)} />
            <span>Keep me in step</span>
          </label>
        )}
        {room.mayTake ? (
          <button type="button" className="btn btn-ghost btn-sm" onClick={take}>
            Lead instead
          </button>
        ) : null}
        {room.leading ? (
          <button type="button" className="btn btn-ghost btn-sm" onClick={end}>
            End for everyone
          </button>
        ) : null}
      </div>
      {error ? <p className="pt-error">{error}</p> : null}
      <LiveChat groupId={groupId} />
    </section>
  );
}

// On the group's page: join what is on, or start something.
export function GroupTogether({ groupId }) {
  const [room, setRoom] = useState(null);
  const [videos, setVideos] = useState(null);
  const [filter, setFilter] = useState('');
  const [error, setError] = useState('');
  useEffect(() => {
    fetchJson(roomUrl(groupId))
      .then((data) => setRoom(data.room))
      .catch(() => {});
  }, [groupId]);
  const choose = () =>
    fetchJson('/api/browse')
      .then((data) => setVideos(data.videos))
      .catch((err) => setError(err.message));
  const start = async (guid) => {
    setError('');
    try {
      await fetchJson('/api/together', { method: 'POST', body: { group: groupId, video: guid } });
      window.location.assign(togetherHref(guid, groupId));
    } catch (err) {
      setError(err.message);
    }
  };
  const wanted = filter.trim().toLowerCase();
  const matches = (videos || []).filter((v) => v.title.toLowerCase().includes(wanted)).slice(0, 20);
  return (
    <section className="card pt-card">
      <h2 className="pt-title">Watch together</h2>
      {room && !room.hidden ? (
        <p className="pt-row">
          <span className="pt-grow">
            <strong translate="no">{room.hostName}</strong> <span>is watching</span> <span translate="no">{room.title}</span>
          </span>
          <Link href={togetherHref(room.video, groupId)} className="btn btn-primary btn-sm">
            Join
          </Link>
        </p>
      ) : (
        <p className="pt-muted">Play a video at the same time as others in this group, wherever they are, with a chat beside it.</p>
      )}
      {videos ? (
        <>
          <input className="input pt-wide" aria-label="Find a video" placeholder="Find a video" value={filter} onChange={(e) => setFilter(e.target.value)} />
          <ul className="pt-list">
            {matches.map((v) => (
              <li key={v.guid} className="pt-row">
                <span className="pt-grow" translate="no">
                  {v.title}
                </span>
                <button type="button" className="btn btn-ghost btn-sm" onClick={() => start(v.guid)}>
                  Start
                </button>
              </li>
            ))}
          </ul>
        </>
      ) : (
        <button type="button" className="btn btn-ghost btn-sm" onClick={choose}>
          Choose a video to start
        </button>
      )}
      {error ? <p className="pt-error">{error}</p> : null}
    </section>
  );
}
