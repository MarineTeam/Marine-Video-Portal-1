import { useCallback, useEffect, useState } from 'react';
import PortalShell from '../components/PortalShell';
import { when } from '../components/features/when';
import { fetchJson } from '../lib/features/fetchJson';
import { withMonitorPage } from '../lib/monitor';
import { pageViewer } from '../lib/portal';

export const getServerSideProps = withMonitorPage(pageViewer);

function Head({ item }) {
  return (
    <>
      <h2 className="pt-title" translate="no">
        {item.role.name} · {item.event.title}
      </h2>
      <p className="pt-muted">
        <span>{when(item.event.startsAt)}</span> <span translate="no">{item.event.location}</span>
      </p>
    </>
  );
}

export default function Serving(shell) {
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const load = useCallback(
    () =>
      fetchJson('/api/serving')
        .then(setData)
        .catch((err) => setError(err.message)),
    []
  );
  useEffect(() => {
    load();
  }, [load]);
  const post = async (item, body) => {
    setBusy(true);
    setError('');
    try {
      await fetchJson('/api/serving', { method: 'POST', body: { event: item.event.id, role: item.role.id, ...body } });
    } catch (err) {
      setError(err.message);
    }
    await load();
    setBusy(false);
  };
  const button = (label, item, body, kind = 'btn-ghost') => (
    <button type="button" className={`btn btn-sm ${kind}`} disabled={busy} onClick={() => post(item, body)}>
      {label}
    </button>
  );
  return (
    <PortalShell {...shell} title="Serving">
      {error ? <p className="pt-error">{error}</p> : null}
      {!data && !error ? <p className="pt-muted">Loading…</p> : null}
      {data && !data.mine.length && !data.open.length ? <p>You are not down to serve at anything coming up.</p> : null}
      <div className="pt-stack">
        {(data?.mine || []).map((item) => (
          <section key={`${item.event.id}${item.role.id}`} className="card pt-card">
            <Head item={item} />
            {item.with.length ? (
              <p>
                <strong>With:</strong> <span translate="no">{item.with.join(', ')}</span>
              </p>
            ) : null}
            <div className="pt-row">
              {item.state === 'asked' ? (
                <>
                  <strong>Can you serve?</strong>
                  {button('Yes, I can', item, { answer: 'yes' }, 'btn-primary')}
                  {button('No, I cannot', item, { answer: 'no' })}
                </>
              ) : null}
              {item.state === 'yes' ? (
                <>
                  <strong role="status">{item.swap ? 'Your place is offered. It is yours until somebody takes it.' : '✓ You are serving'}</strong>
                  {item.swap ? button('Keep my place', item, { swap: false }) : button('Offer my place', item, { swap: true })}
                  {button('I cannot come', item, { answer: 'no' })}
                </>
              ) : null}
              {item.state === 'no' ? (
                <>
                  <span className="pt-muted">You said you cannot.</span>
                  {button('I can after all', item, { answer: 'yes' })}
                </>
              ) : null}
            </div>
          </section>
        ))}
        {data?.open.length ? <h2 className="pt-title">Places you could take</h2> : null}
        {(data?.open || []).map((item) => (
          <section key={`open${item.event.id}${item.role.id}`} className="card pt-card">
            <Head item={item} />
            {button('Take this place', item, { take: true }, 'btn-primary')}
          </section>
        ))}
      </div>
    </PortalShell>
  );
}
