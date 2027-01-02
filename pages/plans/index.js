import { useEffect, useState } from 'react';
import Link from 'next/link';
import PortalShell from '../../components/PortalShell';
import { fetchJson } from '../../lib/features/fetchJson';
import { withMonitorPage } from '../../lib/monitor';
import { pageViewer } from '../../lib/portal';

export const getServerSideProps = withMonitorPage(pageViewer);

const HOW = { push: 'By notification', email: 'By email' };

export default function Plans(shell) {
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  useEffect(() => {
    fetchJson('/api/plans')
      .then(setData)
      .catch((err) => setError(err.message));
  }, []);
  const remind = async (how) => {
    setError('');
    try {
      const { remind: now } = await fetchJson('/api/plans', { method: 'POST', body: { remind: how } });
      setData((d) => ({ ...d, remind: now }));
    } catch (err) {
      setError(err.message);
    }
  };
  return (
    <PortalShell {...shell} title="Reading plans">
      {error ? <p className="pt-error">{error}</p> : null}
      {!data && !error ? <p className="pt-muted">Loading…</p> : null}
      {data?.plans.length === 0 ? <p>There are no reading plans yet.</p> : null}
      <div className="pt-stack">
        {(data?.plans || []).map((p) => (
          <Link key={p.id} href={`/plans/${p.id}`} className="card pt-card pt-series">
            <strong translate="no">{p.title}</strong>
            <span className="pt-muted">{p.joined ? `${p.done} of ${p.length} days read` : `${p.length} days`}</span>
            <span className="pt-text">{p.description}</span>
            {p.joined ? (
              <span className="pt-bar" aria-hidden="true">
                <span style={{ width: `${(p.done / p.length) * 100}%` }} />
              </span>
            ) : null}
          </Link>
        ))}
        {data?.reminders.length && data.plans.some((p) => p.joined) ? (
          <label className="pt-field">
            Send me each day’s reading
            <select className="input" value={data.remind} onChange={(e) => remind(e.target.value)}>
              <option value="off">Do not send it</option>
              {data.reminders.map((how) => (
                <option key={how} value={how}>
                  {HOW[how]}
                </option>
              ))}
            </select>
            {data.remind === 'push' ? <span className="pt-muted">It reaches devices where you have turned notifications on.</span> : null}
          </label>
        ) : null}
      </div>
    </PortalShell>
  );
}
