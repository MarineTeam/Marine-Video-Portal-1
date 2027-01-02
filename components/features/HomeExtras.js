import { useEffect, useState } from 'react';
import Link from 'next/link';
import { fetchJson } from '../../lib/features/fetchJson';
import { watchHref } from '../../lib/watchPath';
import Picks from './Picks';
import { when } from './when';

// The homepage's three strips: live now or soon, what you have been asked to
// watch, and series. Each appears only when there is something in it, and one
// that fails to load is simply absent.
function useList(url, key) {
  const [list, setList] = useState([]);
  useEffect(() => {
    let cancelled = false;
    fetchJson(url)
      .then((data) => {
        if (!cancelled) setList(data[key] || []);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [url, key]);
  return list;
}

const PAGES = [
  ['library', '/library', 'My playlists'],
  ['browse', '/browse', 'Speakers and topics'],
  ['series', '/series', 'Series'],
  ['groups', '/groups', 'My groups'],
  ['live', '/live', 'Events'],
  ['serving', '/serving', 'Serving'],
  ['prayer', '/prayer', 'Prayer'],
  ['family', '/family', 'Family'],
  ['giving', '/giving', 'Giving'],
  ['plans', '/plans', 'Reading plans'],
  ['ask', '/ask', 'Ask the library'],
  ['downloads', '/downloads', 'Downloads'],
];

// Links to the pages that have something in them for this person.
function PageLinks() {
  const [has, setHas] = useState(null);
  useEffect(() => {
    fetchJson('/api/nav')
      .then(setHas)
      .catch(() => {});
  }, []);
  if (!has) return null;
  return (
    <nav className="pt-row" aria-label="More">
      {PAGES.filter(([key]) => has[key]).map(([key, href, label]) => (
        <Link key={key} href={href} className="pt-chip">
          {label}
        </Link>
      ))}
      <Link href="/tv" className="pt-chip">
        Big screen
      </Link>
    </nav>
  );
}

function dueText(due) {
  if (!due) return '';
  const [y, m, d] = due.split('-').map(Number);
  const end = new Date(y, m - 1, d + 1); // the end of that day, where the viewer is
  const days = Math.ceil((end - new Date()) / 86400000);
  if (days < 1) return 'Overdue';
  if (days === 1) return 'Due today';
  if (days === 2) return 'Due tomorrow';
  return `Due ${new Date(y, m - 1, d).toLocaleDateString(undefined, { day: 'numeric', month: 'long' })}`;
}

export default function HomeExtras() {
  const events = useList('/api/live', 'events');
  const required = useList('/api/required', 'required').filter((item) => item.left > 0);
  const series = useList('/api/series', 'series');
  const open = events.find((e) => e.phase === 'on') || events.find((e) => e.phase === 'soon') || events[0];
  return (
    <div className="pt-stack">
      <PageLinks />
      {open ? (
        <div className="card pt-card pt-row">
          <span className="pt-grow">
            {open.phase === 'on' ? <strong className="pt-live">{open.streamed ? 'Live now' : 'On now'}</strong> : <strong><span>{open.streamed ? 'Live' : 'Coming up'}</span> {when(open.startsAt)}</strong>}{' '}
            <span translate="no">{open.title}</span>
          </span>
          <Link href="/live" className={`btn btn-sm ${open.embedUrl ? 'btn-primary' : 'btn-ghost'}`}>
            {open.embedUrl ? 'Watch' : 'Details'}
          </Link>
        </div>
      ) : null}
      {required.map((item) => (
        <section key={item.id} className="card pt-card">
          <div className="pt-row">
            <h2 className="pt-title pt-grow">{item.title}</h2>
            <span className={dueText(item.due) === 'Overdue' ? 'pt-error' : 'pt-muted'}>
              {[dueText(item.due), `${item.left} of ${item.videos.length} left`].filter(Boolean).join(' · ')}
            </span>
          </div>
          {item.note ? <p className="pt-text">{item.note}</p> : null}
          <ul className="pt-list">
            {item.videos.map((video) => (
              <li key={video.guid} className="pt-row">
                <Link href={watchHref(video.guid)} className="pt-link pt-grow">
                  {video.title}
                </Link>
                <span className="pt-muted">{video.finished ? '✓ Finished' : ''}</span>
              </li>
            ))}
          </ul>
        </section>
      ))}
      <Picks />
      {series.length ? (
        <section>
          <div className="pt-row">
            <h2 className="pt-title pt-grow">Series</h2>
            <Link href="/series" className="pt-link">
              All series
            </Link>
          </div>
          <div className="pt-strip">
            {series.slice(0, 8).map((s) => (
              <SeriesCard key={s.id} series={s} />
            ))}
          </div>
        </section>
      ) : null}
    </div>
  );
}

export function SeriesCard({ series }) {
  const total = series.videos.length;
  return (
    <Link href={`/series/${series.id}`} className="card pt-card pt-series">
      <strong>{series.title}</strong>
      <span className="pt-muted">
        {series.finishedCount ? `${series.finishedCount} of ${total} watched` : `${total} ${total === 1 ? 'video' : 'videos'}`}
      </span>
      <span className="pt-bar" aria-hidden="true">
        <span style={{ width: `${(series.finishedCount / total) * 100}%` }} />
      </span>
    </Link>
  );
}
