import { useEffect, useState } from 'react';
import Link from 'next/link';
import { fetchJson } from '../../lib/features/fetchJson';
import LanguagePicker from './LanguagePicker';

// The weekly email, on the caller's own activity page. Shows nothing when an
// admin has not set email up — unless it is already on, so it can be turned off.
function DigestToggle() {
  const [state, setState] = useState(null);
  const [error, setError] = useState('');
  useEffect(() => {
    let cancelled = false;
    fetchJson('/api/digest')
      .then((data) => {
        if (!cancelled) setState(data);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, []);
  if (!state || (!state.available && !state.on)) return null;

  const set = async (on) => {
    setError('');
    setState({ ...state, on });
    try {
      await fetchJson('/api/digest', { method: 'POST', body: { on } });
    } catch (err) {
      setState({ ...state, on: !on });
      setError(err.message);
    }
  };
  return (
    <section className="card pt-card">
      <label className="pt-check">
        <input type="checkbox" checked={state.on} onChange={(e) => set(e.target.checked)} />
        <span>
          <strong>Weekly email</strong>
          <span className="pt-muted">New videos, anything you have been asked to watch, and what you left unfinished.</span>
        </span>
      </label>
      {error ? <p className="pt-error">{error}</p> : null}
    </section>
  );
}

// While staff and group leaders are shown who has gone quiet, everyone is told.
function FollowUpNotice() {
  const [on, setOn] = useState(false);
  useEffect(() => {
    fetchJson('/api/follow-up')
      .then((data) => setOn(data.on === true))
      .catch(() => {});
  }, []);
  return on ? (
    <p className="pt-muted">
      So that nobody is missed, the people who run this portal and the leaders of your groups can see when you last visited, whether you are new, and
      events you signed up for and could not come to. They can keep private notes to follow up.
    </p>
  ) : null;
}

// What these features add to a person's own activity page.
export default function ActivityExtras() {
  return (
    <div className="pt-stack">
      <p>
        <Link href="/my-notes" className="pt-link">
          My notes
        </Link>
      </p>
      <LanguagePicker />
      <DigestToggle />
      <FollowUpNotice />
    </div>
  );
}
