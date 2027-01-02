import { useEffect, useState } from 'react';
import Link from 'next/link';
import PortalShell from '../components/PortalShell';
import LiveChat from '../components/features/LiveChat';
import { when } from '../components/features/when';
import { fetchJson } from '../lib/features/fetchJson';
import { withMonitorPage } from '../lib/monitor';
import { pageViewer } from '../lib/portal';
import { watchHref } from '../lib/watchPath';

export const getServerSideProps = withMonitorPage(pageViewer);

export default function Live(shell) {
  const [events, setEvents] = useState(null);
  const [past, setPast] = useState([]);
  const [error, setError] = useState('');
  // Checked every minute, so someone who arrives early sees it open. The frame
  // below is keyed by the event, so a check never restarts a playing stream.
  useEffect(() => {
    let cancelled = false;
    const load = () =>
      fetchJson('/api/live')
        .then((data) => {
          if (cancelled) return;
          setEvents(data.events);
          setPast(data.past);
          setError('');
        })
        .catch((err) => {
          if (!cancelled) setError(err.message);
        });
    load();
    const timer = setInterval(load, 60000);
    return () => {
      cancelled = true;
      clearInterval(timer);
    };
  }, []);

  const remind = async (event, on) => {
    const mark = (value) => setEvents((list) => list.map((e) => (e.id === event.id ? { ...e, remind: value } : e)));
    mark(on);
    try {
      await fetchJson('/api/live', { method: 'POST', body: { id: event.id, remind: on } });
    } catch (err) {
      mark(!on);
      setError(err.message);
    }
  };

  return (
    <PortalShell {...shell} title="Live">
      {error ? <p className="pt-error">{error}</p> : null}
      {events === null && !error ? <p className="pt-muted">Loading…</p> : null}
      {events?.length === 0 ? <p>Nothing is live, and nothing is scheduled yet.</p> : null}
      <div className="pt-stack">
        {(events || []).map((event) => (
          <section key={event.id} className="card pt-card">
            <h2 className="pt-title" translate="no">{event.title}</h2>
            <p className="pt-muted">
              {event.phase === 'on' ? <strong className="pt-live">Live now</strong> : null}{' '}
              {event.phase === 'on' ? `since ${when(event.startsAt)}` : when(event.startsAt)}
            </p>
            {event.embedUrl ? (
              <div className="pt-frame">
                <iframe
                  src={event.embedUrl}
                  title={event.title}
                  allow="autoplay; encrypted-media; picture-in-picture; fullscreen"
                  allowFullScreen
                />
              </div>
            ) : (
              <p>The player opens here 15 minutes before it starts.</p>
            )}
            {event.phase === 'upcoming' ? (
              <div className="pt-row">
                {event.remind === undefined ? null : (
                  <label className="pt-check">
                    <input type="checkbox" checked={event.remind} onChange={(e) => remind(event, e.target.checked)} />
                    <span>Remind me that morning</span>
                  </label>
                )}
                <a href={`/api/live?ics=${event.id}`} className="btn btn-ghost btn-sm">
                  Add to calendar
                </a>
              </div>
            ) : null}
            {event.chat ? <LiveChat eventId={event.id} /> : null}
            {event.description ? <p className="pt-text">{event.description}</p> : null}
          </section>
        ))}
      </div>
      {past.length ? (
        <section>
          <h2 className="pt-title">Past events</h2>
          <ul className="pt-list">
            {past.map((event) => (
              <li key={event.id} className="card pt-card pt-row">
                <span className="pt-grow" translate="no">
                  {event.title} <span className="pt-muted">{when(event.startsAt)}</span>
                </span>
                <Link href={watchHref(event.recordingId)} className="btn btn-ghost btn-sm">
                  Watch the recording
                </Link>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
    </PortalShell>
  );
}
