import { useEffect, useState } from 'react';
import Link from 'next/link';
import { fetchJson } from '../../lib/features/fetchJson';
import { clock } from '../../lib/features/util';
import { watchHref } from '../../lib/watchPath';

// Offered beside the results of an ordinary search, and run only when pressed.
export default function MeaningSearch({ query }) {
  const [on, setOn] = useState(false);
  const [state, setState] = useState({ query: '' });
  const wanted = query.trim();
  const asked = wanted.length >= 3;
  useEffect(() => {
    if (!asked) return;
    fetchJson('/api/meaning')
      .then((data) => setOn(data.on === true))
      .catch(() => {});
  }, [asked]);
  if (!on || !asked) return null;
  const mine = state.query === wanted ? state : {};
  const look = () => {
    setState({ query: wanted, busy: true });
    fetchJson('/api/meaning', { method: 'POST', body: { query: wanted } })
      .then(({ results }) => setState((now) => (now.query === wanted ? { query: wanted, results } : now)))
      .catch((err) => setState((now) => (now.query === wanted ? { query: wanted, error: err.message } : now)));
  };
  return (
    <section className="pt-gap">
      {mine.results ? null : (
        <button type="button" className="btn btn-ghost btn-sm" disabled={mine.busy} onClick={look}>
          {mine.busy ? 'Looking…' : 'Look for videos about this, in any words or language'}
        </button>
      )}
      {mine.error ? <p className="pt-error">{mine.error}</p> : null}
      {mine.results ? (
        <div role="status">
          <h2 className="pt-title">Closest in meaning</h2>
          {mine.results.length ? null : <p>Nothing close was found.</p>}
          <ul className="pt-list">
            {mine.results.map((r) => (
              <li key={r.guid} className="card pt-card">
                <Link href={`${watchHref(r.guid)}?t=${r.at}`} className="pt-link" translate="no">
                  {r.title}, {clock(r.at)}
                </Link>
                <p className="pt-text pt-muted" translate="no">“{r.text}”</p>
              </li>
            ))}
          </ul>
        </div>
      ) : null}
    </section>
  );
}
