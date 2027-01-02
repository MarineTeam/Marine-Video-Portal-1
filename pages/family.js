import { useCallback, useEffect, useState } from 'react';
import PortalShell from '../components/PortalShell';
import { fetchJson } from '../lib/features/fetchJson';
import { withMonitorPage } from '../lib/monitor';
import { pageViewer } from '../lib/portal';

export const getServerSideProps = withMonitorPage(pageViewer);

// A whole new page, so that nothing the parent had open is left in it.
// eslint-disable-next-line @next/next/no-location-assign-relative-destination
const handOver = () => window.location.assign('/kids');

export default function Family(shell) {
  const [data, setData] = useState(null);
  const [rows, setRows] = useState([]);
  const [pin, setPin] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const load = useCallback(
    () =>
      fetchJson('/api/kids-mode')
        .then((next) => {
          setData(next);
          setRows(next.profiles?.length ? next.profiles : [{ name: '' }]);
        })
        .catch((err) => setError(err.message)),
    []
  );
  useEffect(() => {
    load();
  }, [load]);
  const run = async (body, after) => {
    setBusy(true);
    setError('');
    setMessage('');
    try {
      await fetchJson('/api/kids-mode', { method: 'POST', body });
      await after();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };
  const change = (i, patch) => setRows(rows.map((row, n) => (n === i ? { ...row, ...patch } : row)));
  return (
    <PortalShell {...shell} title="Family">
      {error ? <p className="pt-error">{error}</p> : null}
      {!data && !error ? <p className="pt-muted">Loading…</p> : null}
      {data && !data.on ? <p>Children’s profiles are not turned on here.</p> : null}
      {data?.on ? (
        <div className="pt-stack">
          <section className="card pt-card">
            <h2 className="pt-title">Who is watching?</h2>
            <p className="pt-muted">
              A child sees only videos marked as suitable, and nothing else here. Your number brings you back. Signing out does too, so a child
              who can sign in as you without a password could do that. Close any other tabs of this portal first.
            </p>
            {data.profiles.length ? (
              <div className="pt-row">
                {data.profiles.map((p) => (
                  <button key={p.id} type="button" className="pt-kid" style={{ background: p.colour }} disabled={busy || !data.hasPin} translate="no" onClick={() => run({ start: p.id }, handOver)}>
                    {p.name}
                  </button>
                ))}
              </div>
            ) : (
              <p>Add a child below.</p>
            )}
            {data.profiles.length && !data.hasPin ? <p>Choose your number first.</p> : null}
          </section>
          <form
            className="card pt-card"
            onSubmit={(e) => {
              e.preventDefault();
              run({ pin }, async () => {
                setPin('');
                setMessage('Your number is saved.');
                await load();
              });
            }}
          >
            <label className="pt-field">
              {data.hasPin ? 'Change your number' : 'Choose your number, 4 to 8 digits'}
              <input className="input" type="password" inputMode="numeric" autoComplete="new-password" pattern="[0-9]{4,8}" required value={pin} onChange={(e) => setPin(e.target.value)} />
            </label>
            <button type="submit" className="btn btn-primary btn-sm" disabled={busy}>
              Save the number
            </button>
          </form>
          <form
            className="card pt-card"
            onSubmit={(e) => {
              e.preventDefault();
              const gone = data.profiles.filter((p) => !rows.some((r) => r.id === p.id && r.name.trim()));
              if (gone.length && !window.confirm('Remove a child, and what they have watched?')) return;
              run({ profiles: rows }, async () => {
                setMessage('Saved.');
                await load();
              });
            }}
          >
            <h2 className="pt-title">Children</h2>
            <p className="pt-muted">A first name is enough. The people who run the portal are not shown it.</p>
            {rows.map((row, i) => (
              <div key={row.id || i} className="pt-row">
                <input className="input pt-grow" aria-label="Child’s name" maxLength={30} value={row.name} onChange={(e) => change(i, { name: e.target.value })} />
                {data.colours.map((colour, n) => (
                  <button key={colour} type="button" className="pt-dot" style={{ background: colour }} aria-label={`Colour ${n + 1}`} aria-pressed={row.colour === colour} onClick={() => change(i, { colour })} />
                ))}
              </div>
            ))}
            <div className="pt-row">
              {rows.length < 8 ? (
                <button type="button" className="btn btn-ghost btn-sm" onClick={() => setRows([...rows, { name: '' }])}>
                  Add a child
                </button>
              ) : null}
              <button type="submit" className="btn btn-primary btn-sm" disabled={busy}>
                Save
              </button>
            </div>
          </form>
          <p role="status">{message}</p>
        </div>
      ) : null}
    </PortalShell>
  );
}
