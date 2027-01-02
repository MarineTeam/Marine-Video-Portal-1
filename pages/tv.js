import { useEffect, useRef, useState } from 'react';
import Head from 'next/head';
import { fetchJson } from '../lib/features/fetchJson';
import { withMonitorPage } from '../lib/monitor';
import { pageViewer } from '../lib/portal';
import { watchHref } from '../lib/watchPath';

export const getServerSideProps = withMonitorPage(pageViewer);

const ROW = 30;
const ARROWS = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };

// The card nearest in the direction pressed. Measured on the screen, so rows of
// different lengths and widths need no bookkeeping.
function nearest(from, cards, [dx, dy]) {
  const centre = (el) => {
    const r = el.getBoundingClientRect();
    return { x: r.left + r.width / 2, y: r.top + r.height / 2, h: r.height };
  };
  const here = centre(from);
  let best = null;
  for (const card of cards) {
    const to = centre(card);
    const along = (to.x - here.x) * dx + (to.y - here.y) * dy;
    const across = Math.abs(dx ? to.y - here.y : to.x - here.x);
    if (card === from || along < 5 || (dx && across > here.h / 2)) continue;
    // Up and down go to the next row first, and only then sideways.
    const far = dx ? along : along * 10 + across;
    if (!best || far < best.far) best = { card, far };
  }
  return best?.card;
}

// For a television's browser or a computer across the room: large cards, and
// everything reachable with a remote's arrows and OK. Signing in is the same.
export default function BigScreen({ siteName }) {
  const [rows, setRows] = useState(null);
  const [error, setError] = useState('');
  const page = useRef(null);
  useEffect(() => {
    Promise.all([fetchJson('/api/browse'), fetchJson('/api/series').catch(() => ({ series: [] }))])
      .then(([{ videos }, { series }]) => {
        const byGuid = new Map(videos.map((v) => [v.guid, v]));
        const newest = [...videos].sort((a, b) => Date.parse(b.publishedAt || 0) - Date.parse(a.publishedAt || 0));
        setRows(
          [
            { title: 'Continue watching', videos: newest.filter((v) => v.seconds > 30) },
            { title: 'New', videos: newest },
            ...series.map((s) => ({ title: s.title, own: true, videos: s.videos.map((v) => byGuid.get(v.guid)).filter(Boolean) })),
          ].filter((row) => row.videos.length)
        );
      })
      .catch((err) => setError(err.message));
  }, []);
  useEffect(() => {
    if (!rows) return undefined;
    const cards = () => [...page.current.querySelectorAll('a')];
    cards()[0]?.focus();
    const press = (event) => {
      const direction = ARROWS[event.key];
      if (!direction) return;
      event.preventDefault();
      const all = cards();
      const next = all.includes(document.activeElement) ? nearest(document.activeElement, all, direction) : all[0];
      next?.focus({ preventScroll: true });
      next?.scrollIntoView({ block: 'center', inline: 'center', behavior: 'smooth' });
    };
    window.addEventListener('keydown', press);
    return () => window.removeEventListener('keydown', press);
  }, [rows]);
  return (
    <main className="pt-tv" ref={page}>
      <Head>
        <title>{siteName || 'Videos'}</title>
      </Head>
      <h1 translate="no">{siteName || 'Videos'}</h1>
      {error ? <p className="pt-error">{error}</p> : null}
      {!rows && !error ? <p>Loading…</p> : null}
      {rows?.length === 0 ? <p>There is nothing to watch yet.</p> : null}
      {(rows || []).map((row, i) => (
        <section key={i}>
          <h2 translate={row.own ? 'no' : undefined}>{row.title}</h2>
          <div className="pt-tv-row" translate="no">
            {row.videos.slice(0, ROW).map((v) => (
              <a key={v.guid} href={`${watchHref(v.guid)}?tv=1`}>
                {v.thumbnail ? <img src={v.thumbnail} alt="" loading="lazy" /> : null}
                <span>{v.title}</span>
              </a>
            ))}
          </div>
        </section>
      ))}
    </main>
  );
}
