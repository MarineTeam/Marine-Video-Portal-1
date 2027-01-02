import { useEffect, useState } from 'react';
import Link from 'next/link';
import PortalShell from '../components/PortalShell';
import LiveChat from '../components/features/LiveChat';
import LiveAsk from '../components/features/LiveAsk';
import { when } from '../components/features/when';
import { fetchJson } from '../lib/features/fetchJson';
import { withMonitorPage } from '../lib/monitor';
import { pageViewer } from '../lib/portal';
import { watchHref } from '../lib/watchPath';

export const getServerSideProps = withMonitorPage(pageViewer);

function SignUp({ signup, onChange }) {
  const [busy, setBusy] = useState(false);
  const change = async (going) => {
    setBusy(true);
    await onChange(going);
    setBusy(false);
  };
  const left = signup.places === null ? null : signup.places - signup.taken;
  return (
    <div className="pt-row">
      {signup.state === 'none' ? (
        <button type="button" className="btn btn-primary btn-sm" disabled={busy} onClick={() => change(true)}>
          {left === 0 ? 'Join the waiting list' : 'Sign up'}
        </button>
      ) : (
        <>
          <strong role="status">{signup.state === 'going' ? '✓ You have a place' : 'You are on the waiting list'}</strong>
          <button type="button" className="btn btn-ghost btn-sm" disabled={busy} onClick={() => change(false)}>
            I cannot come
          </button>
        </>
      )}
      <span className="pt-muted">
        {left === null ? `${signup.taken} signed up` : left === 0 ? 'Full' : `${left} of ${signup.places} places left`}
      </span>
    </div>
  );
}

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

  const go = async (event, going) => {
    setError('');
    try {
      const { signup } = await fetchJson('/api/live', { method: 'POST', body: { id: event.id, going } });
      setEvents((list) => list.map((e) => (e.id === event.id ? { ...e, signup, remind: e.remind === undefined ? undefined : going } : e)));
    } catch (err) {
      setError(err.message);
    }
  };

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
    <PortalShell {...shell} title="Events">
      {error ? <p className="pt-error">{error}</p> : null}
      {events === null && !error ? <p className="pt-muted">Loading…</p> : null}
      {events?.length === 0 ? <p>Nothing is on, and nothing is scheduled yet.</p> : null}
      <div className="pt-stack">
        {(events || []).map((event) => (
          <section key={event.id} className="card pt-card">
            <h2 className="pt-title" translate="no">{event.title}</h2>
            <p className="pt-muted">
              {event.phase === 'on' ? <strong className="pt-live">{event.streamed ? 'Live now' : 'On now'}</strong> : null}{' '}
              {event.phase === 'on' ? <span>since</span> : null} <span>{when(event.startsAt)}</span>
            </p>
            {event.location ? (
              <p>
                <strong>Where:</strong> <span translate="no">{event.location}</span>
              </p>
            ) : null}
            {event.embedUrl ? (
              <div className="pt-frame">
                <iframe
                  src={event.embedUrl}
                  title={event.title}
                  allow="autoplay; encrypted-media; picture-in-picture; fullscreen"
                  allowFullScreen
                />
              </div>
            ) : event.streamed ? (
              <p>The player opens here 15 minutes before it starts.</p>
            ) : null}
            {event.signup ? <SignUp signup={event.signup} onChange={(going) => go(event, going)} /> : null}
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
            {event.questions ? <LiveAsk eventId={event.id} on={event.phase !== 'upcoming'} /> : null}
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
