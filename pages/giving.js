import { useCallback, useEffect, useState } from 'react';
import { useRouter } from 'next/router';
import PortalShell from '../components/PortalShell';
import { fetchJson } from '../lib/features/fetchJson';
import { withMonitorPage } from '../lib/monitor';
import { pageViewer } from '../lib/portal';

export const getServerSideProps = withMonitorPage(pageViewer);

const money = (amount, currency) =>
  new Intl.NumberFormat(typeof navigator === 'undefined' ? 'en' : navigator.language, {
    style: 'currency',
    currency,
    ...(Number.isInteger(amount) ? { maximumFractionDigits: 0 } : {}),
  }).format(amount);

function Statement({ year }) {
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  useEffect(() => {
    fetchJson(`/api/giving?year=${year}`)
      .then(setData)
      .catch((err) => setError(err.message));
  }, [year]);
  if (error) return <p className="pt-error">{error}</p>;
  if (!data) return <p className="pt-muted">Loading…</p>;
  if (!data.gifts.length) return <p>{`You gave nothing here in ${year}.`}</p>;
  return (
    <>
      <p className="pt-noprint">
        <button type="button" className="btn btn-primary btn-sm" onClick={() => window.print()}>
          Print or save as PDF
        </button>
      </p>
      <section className="pt-paper">
        <h2 translate="no">{data.name}</h2>
        <p className="pt-text">{data.address}</p>
        <h3>{`Gifts in ${year}`}</h3>
        <p translate="no">{data.person === data.email ? data.email : `${data.person}, ${data.email}`}</p>
        <table className="pt-table">
          <tbody>
            {data.gifts.map((g, i) => (
              <tr key={i}>
                <td translate="no">{g.day}</td>
                <td>{g.fund}</td>
                <td translate="no">{money(g.amount, g.currency)}</td>
              </tr>
            ))}
            {data.totals.map((t) => (
              <tr key={t.currency}>
                <th colSpan={2}>Total</th>
                <th translate="no">{money(t.amount, t.currency)}</th>
              </tr>
            ))}
          </tbody>
        </table>
        <p className="pt-text">{data.line}</p>
      </section>
    </>
  );
}

export default function Giving(shell) {
  const { query } = useRouter();
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [form, setForm] = useState({ amount: '', fund: '', monthly: false });
  const [year, setYear] = useState(null);
  const load = useCallback(
    () =>
      fetchJson('/api/giving')
        .then((next) => {
          setData(next);
          setForm((f) => ({ ...f, fund: next.funds?.[0] || '' }));
        })
        .catch((err) => setError(err.message)),
    []
  );
  useEffect(() => {
    load();
  }, [load]);
  // Coming back with the browser's Back button finds the page as it was left.
  useEffect(() => {
    const back = (event) => event.persisted && setBusy(false);
    window.addEventListener('pageshow', back);
    return () => window.removeEventListener('pageshow', back);
  }, []);
  const go = async (body) => {
    setBusy(true);
    setError('');
    try {
      window.location.assign((await fetchJson('/api/giving', { method: 'POST', body })).url);
    } catch (err) {
      setError(err.message);
      setBusy(false);
    }
  };
  const change = (patch) => setForm({ ...form, ...patch });
  const thisYear = new Date().getFullYear();
  return (
    <PortalShell {...shell} title="Giving">
      {query.thanks ? (
        <p className="card pt-card" role="status">
          Thank you for your gift. Stripe will email you a receipt if the people who run this portal have turned that on.
        </p>
      ) : null}
      {error ? <p className="pt-error">{error}</p> : null}
      {!data && !error ? <p className="pt-muted">Loading…</p> : null}
      {data && !data.on && !data.given ? <p>Giving is not open here.</p> : null}
      <div className="pt-stack pt-noprint">
        {data?.on ? (
          <form
            className="card pt-card"
            onSubmit={(e) => {
              e.preventDefault();
              go({ ...form, amount: Number(form.amount) });
            }}
          >
            <p>
              To: <strong translate="no">{data.name}</strong>
            </p>
            <div className="pt-row">
              {data.amounts.map((amount) => (
                <button key={amount} type="button" className="btn btn-ghost btn-sm" translate="no" aria-pressed={Number(form.amount) === amount} onClick={() => change({ amount: String(amount) })}>
                  {money(amount, data.currency)}
                </button>
              ))}
            </div>
            <label className="pt-field">
              <span>
                Amount <span translate="no">{data.currency.toUpperCase()}</span>
              </span>
              <input className="input" type="number" min="1" step="any" inputMode="decimal" required value={form.amount} onChange={(e) => change({ amount: e.target.value })} />
            </label>
            {data.funds.length ? (
              <label className="pt-field">
                What it is for
                <select className="input" value={form.fund} onChange={(e) => change({ fund: e.target.value })}>
                  {data.funds.map((fund) => (
                    <option key={fund} translate="no">
                      {fund}
                    </option>
                  ))}
                </select>
              </label>
            ) : null}
            <label className="pt-check">
              <input type="checkbox" checked={form.monthly} onChange={(e) => change({ monthly: e.target.checked })} />
              <span>Give this every month, until I stop it</span>
            </label>
            <button type="submit" className="btn btn-primary btn-sm" disabled={busy}>
              {busy ? 'Opening Stripe…' : 'Go on to pay'}
            </button>
            <p className="pt-muted">You pay on Stripe’s own page. This portal never sees your card.</p>
          </form>
        ) : null}
        {data?.given ? (
          <section className="card pt-card">
            <h2 className="pt-title">Your gifts</h2>
            {data.monthly.map((m, i) => (
              <p key={i}>
                <strong translate="no">{m.currency ? money(m.amount, m.currency) : ''}</strong> <span>every month</span> <span translate="no">{m.fund}</span>
              </p>
            ))}
            <div className="pt-row">
              <button type="button" className="btn btn-ghost btn-sm" disabled={busy} onClick={() => go({ manage: true })}>
                Change or stop a monthly gift
              </button>
              {[thisYear, thisYear - 1, thisYear - 2].map((y) => (
                <button key={y} type="button" className="btn btn-ghost btn-sm" aria-pressed={year === y} onClick={() => setYear(year === y ? null : y)}>
                  {`Statement for ${y}`}
                </button>
              ))}
            </div>
          </section>
        ) : null}
      </div>
      {year ? <Statement key={year} year={year} /> : null}
    </PortalShell>
  );
}
