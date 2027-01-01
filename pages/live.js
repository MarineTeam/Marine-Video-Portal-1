import { useEffect, useState } from 'react';
import PortalShell from '../components/PortalShell';
import { when } from '../components/features/when';
import { fetchJson } from '../lib/features/fetchJson';
import { withMonitorPage } from '../lib/monitor';
import { pageViewer } from '../lib/portal';

export const getServerSideProps = withMonitorPage(pageViewer);

export default function Live(shell) {
  const [events, setEvents] = useState(null);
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

  return (
    <PortalShell {...shell} title="Live">
      {error && !events ? <p className="pt-error">{error}</p> : null}
      {events === null && !error ? <p className="pt-muted">Loading…</p> : null}
      {events?.length === 0 ? <p>Nothing is live, and nothing is scheduled yet.</p> : null}
      <div className="pt-stack">
        {(events || []).map((event) => (
          <section key={event.id} className="card pt-card">
            <h2 className="pt-title">{event.title}</h2>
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
            {event.description ? <p className="pt-text">{event.description}</p> : null}
          </section>
        ))}
      </div>
    </PortalShell>
  );
}
