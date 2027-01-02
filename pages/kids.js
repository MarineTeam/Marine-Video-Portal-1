import { useCallback, useEffect, useRef, useState } from 'react';
import Head from 'next/head';
import { fetchJson } from '../lib/features/fetchJson';
import { withMonitorPage } from '../lib/monitor';
import { pageKid } from '../lib/portal';

export const getServerSideProps = withMonitorPage(pageKid);

const SAVE_MS = 10000;

function KidPlayer({ video, onClose }) {
  const frame = useRef(null);
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  useEffect(() => {
    fetchJson(`/api/kids?video=${encodeURIComponent(video)}`)
      .then(setData)
      .catch((err) => setError(err.message));
  }, [video]);
  useEffect(() => {
    if (!data) return undefined;
    let stopped = false;
    let player = null;
    let sent = 0;
    const save = (seconds, duration) =>
      fetchJson('/api/kids', { method: 'POST', body: { video, seconds, duration } }).catch(() => {});
    import('player.js')
      .then((mod) => {
        const { Player } = mod.default?.Player ? mod.default : mod;
        if (stopped || !frame.current || !Player) return;
        player = new Player(frame.current);
        player.on('ready', () => {
          if (data.at > 5) player.setCurrentTime(data.at);
          player.on('timeupdate', ({ seconds, duration }) => {
            if (stopped || !duration || Date.now() - sent < SAVE_MS) return;
            sent = Date.now();
            save(seconds, duration);
          });
          player.on('ended', () => player.getDuration((d) => !stopped && d && save(d, d)));
        });
      })
      .catch(() => {}); // it still plays, and does not remember where
    return () => {
      stopped = true;
    };
  }, [data, video]);
  return (
    <section>
      <button type="button" className="btn btn-primary" onClick={onClose}>
        ← Back
      </button>
      {error ? <p className="pt-error">{error}</p> : null}
      {data ? (
        <>
          <h2 translate="no">{data.title}</h2>
          <div className="pt-frame">
            <iframe ref={frame} src={data.embedUrl} title={data.title} allow="accelerometer; gyroscope; autoplay; encrypted-media; picture-in-picture; fullscreen" allowFullScreen />
          </div>
        </>
      ) : null}
    </section>
  );
}

function GrownUps() {
  const [open, setOpen] = useState(false);
  const [pin, setPin] = useState('');
  const [error, setError] = useState('');
  const leave = (event) => {
    event.preventDefault();
    setError('');
    fetchJson('/api/kids', { method: 'POST', body: { pin } })
      // eslint-disable-next-line @next/next/no-location-assign-relative-destination -- a whole new page, for somebody else
      .then(() => window.location.assign('/'))
      .catch((err) => {
        setPin('');
        setError(err.message);
      });
  };
  return open ? (
    <form className="pt-row" onSubmit={leave}>
      <input className="input pt-pin" type="password" inputMode="numeric" autoComplete="off" aria-label="Your number" placeholder="Your number" maxLength={8} value={pin} onChange={(e) => setPin(e.target.value)} />
      <button type="submit" className="btn btn-primary btn-sm">
        Leave
      </button>
      <button type="button" className="btn btn-ghost btn-sm" onClick={() => setOpen(false)}>
        Cancel
      </button>
      {error ? <span className="pt-error">{error}</span> : null}
    </form>
  ) : (
    <button type="button" className="btn btn-ghost btn-sm" onClick={() => setOpen(true)}>
      Grown-ups
    </button>
  );
}

export default function Kids() {
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [playing, setPlaying] = useState('');
  const load = useCallback(
    () =>
      fetchJson('/api/kids')
        .then(setData)
        .catch((err) => setError(err.message)),
    []
  );
  useEffect(() => {
    if (!playing) load();
  }, [load, playing]);
  return (
    <main className="pt-kids">
      <Head>
        <title>Videos for you</title>
      </Head>
      <header className="pt-row">
        <h1 className="pt-grow">
          {data ? <span className="pt-kid-name" style={{ background: data.colour }} translate="no">{data.name}</span> : null}
        </h1>
        <GrownUps />
      </header>
      {error ? <p className="pt-error">{error}</p> : null}
      {!data && !error ? <p className="pt-muted">Loading…</p> : null}
      {playing ? <KidPlayer key={playing} video={playing} onClose={() => setPlaying('')} /> : null}
      {data && !playing ? (
        <div className="pt-grid">
          {data.videos.length ? null : <p>There are no videos for you yet.</p>}
          {data.videos.map((v) => (
            <button key={v.guid} type="button" className="card pt-video pt-kid-video" onClick={() => setPlaying(v.guid)}>
              {v.thumbnail ? <img src={v.thumbnail} alt="" loading="lazy" /> : null}
              <strong translate="no">{v.title}</strong>
              {v.done || v.at > 5 ? <span className="pt-muted">{v.done ? '✓ Watched' : 'Carry on'}</span> : null}
            </button>
          ))}
        </div>
      ) : null}
    </main>
  );
}
