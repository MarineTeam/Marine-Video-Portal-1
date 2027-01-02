import { useEffect, useState } from 'react';
import Link from 'next/link';
import PortalShell from '../../components/PortalShell';
import { when } from '../../components/features/when';
import { fetchJson } from '../../lib/features/fetchJson';
import { withMonitorPage } from '../../lib/monitor';
import { pageViewer } from '../../lib/portal';

async function gssp(context) {
  const page = await pageViewer(context);
  const { code } = context.query;
  return page.props
    ? { props: { ...page.props, id: String(context.params.id), code: typeof code === 'string' ? code : '' } }
    : page;
}

export const getServerSideProps = withMonitorPage(gssp);

// Where the code on an event's poster leads.
export default function CheckIn({ id, code, ...shell }) {
  const [event, setEvent] = useState(null);
  const [error, setError] = useState('');
  useEffect(() => {
    fetchJson(`/api/checkin?${new URLSearchParams({ id, code })}`)
      .then(setEvent)
      .catch((err) => setError(err.message === 'Not found' ? 'This code is not for an event of yours.' : err.message));
  }, [id, code]);
  const go = async () => {
    setError('');
    try {
      await fetchJson('/api/checkin', { method: 'POST', body: { id, code } });
      setEvent((e) => ({ ...e, done: true }));
    } catch (err) {
      setError(err.message);
    }
  };
  return (
    <PortalShell {...shell} title="Check in">
      {error ? <p className="pt-error">{error}</p> : null}
      {!event && !error ? <p className="pt-muted">Loading…</p> : null}
      {event ? (
        <section className="card pt-card">
          <h2 className="pt-title" translate="no">
            {event.title}
          </h2>
          <p className="pt-muted">{when(event.startsAt)}</p>
          {event.done ? (
            <p role="status">✓ You are checked in. Welcome!</p>
          ) : event.open ? (
            <button type="button" className="btn btn-primary" onClick={go}>
              Check in
            </button>
          ) : (
            <p>Checking in opens two hours before the start.</p>
          )}
        </section>
      ) : null}
      <p>
        <Link href="/live" className="pt-link">
          All events
        </Link>
      </p>
    </PortalShell>
  );
}
