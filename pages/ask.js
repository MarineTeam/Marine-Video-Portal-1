import { useState } from 'react';
import Link from 'next/link';
import PortalShell from '../components/PortalShell';
import { clock } from '../lib/features/util';
import { aiOn } from '../lib/features/ai';
import { fetchJson } from '../lib/features/fetchJson';
import { withMonitorPage } from '../lib/monitor';
import { pageViewer } from '../lib/portal';
import { watchHref } from '../lib/watchPath';

async function gssp(context) {
  return aiOn() ? pageViewer(context) : { notFound: true };
}

export const getServerSideProps = withMonitorPage(gssp);

export default function Ask(shell) {
  const [question, setQuestion] = useState('');
  const [answer, setAnswer] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const ask = async (event) => {
    event.preventDefault();
    setBusy(true);
    setError('');
    setAnswer(null);
    try {
      setAnswer(await fetchJson('/api/ask', { method: 'POST', body: { question } }));
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };
  return (
    <PortalShell {...shell} title="Ask the library">
      <p className="pt-muted">
        Answers come only from what is said in the videos you can watch, in any language. An AI writes them from machine
        transcripts, so listen to the moment itself before relying on one.
      </p>
      <form className="pt-row" onSubmit={ask}>
        <label className="pt-field pt-grow">
          Your question
          <input className="input" required minLength={3} maxLength={300} value={question} onChange={(e) => setQuestion(e.target.value)} />
        </label>
        <button type="submit" className="btn btn-primary btn-sm" disabled={busy}>
          Ask
        </button>
      </form>
      <div role="status">{busy ? <p className="pt-muted">Looking through the recordings. This can take half a minute.</p> : null}</div>
      {error ? <p className="pt-error">{error}</p> : null}
      {answer && !answer.found ? <p>Nothing in the videos you can watch answers that.</p> : null}
      {answer?.found ? (
        <>
          <p className="pt-text card pt-card">{answer.answer}</p>
          <h2 className="pt-title">Where it comes from</h2>
          <ul className="pt-list">
            {answer.sources.map((s) => (
              <li key={`${s.guid}:${s.at}`} className="card pt-card" translate="no">
                <Link href={`${watchHref(s.guid)}?t=${s.at}`} className="pt-link">
                  {s.title}, {clock(s.at)}
                </Link>
                <p className="pt-text pt-muted" lang={s.lang || undefined}>
                  “{s.text}”
                </p>
              </li>
            ))}
          </ul>
        </>
      ) : null}
    </PortalShell>
  );
}
