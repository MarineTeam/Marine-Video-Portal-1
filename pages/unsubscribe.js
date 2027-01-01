import { useState } from 'react';
import Head from 'next/head';
import { useRouter } from 'next/router';
import { fetchJson } from '../lib/features/fetchJson';

// Where the weekly email's 'Stop these emails' link goes. Needs no sign-in: the
// token in the address is the whole of what it can do (pages/api/unsubscribe.js).
// It asks for a click because mail scanners open links on their own.
export default function Unsubscribe() {
  const router = useRouter();
  const [state, setState] = useState('ask');
  const [error, setError] = useState('');
  const token = typeof router.query.token === 'string' ? router.query.token : '';

  const stop = async () => {
    setState('busy');
    setError('');
    try {
      await fetchJson(`/api/unsubscribe?token=${encodeURIComponent(token)}`, { method: 'POST' });
      setState('done');
    } catch (err) {
      setError(err.message);
      setState('ask');
    }
  };
  return (
    <main className="pt-lone">
      <Head>
        <title>Weekly email</title>
        <meta name="robots" content="noindex" />
      </Head>
      <div className="card pt-card">
        <h1 className="pt-title">Weekly email</h1>
        {state === 'done' ? (
          <p>Done. You won&apos;t get the weekly email any more. You can turn it back on from your activity page.</p>
        ) : (
          <>
            <p>Stop getting the weekly email?</p>
            <button
              type="button"
              className="btn btn-primary"
              onClick={stop}
              disabled={state === 'busy' || !router.isReady}
            >
              {state === 'busy' ? 'Stopping…' : 'Stop the weekly email'}
            </button>
            {error ? <p className="pt-error">{error}</p> : null}
          </>
        )}
      </div>
    </main>
  );
}
