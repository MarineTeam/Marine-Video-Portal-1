import { useCallback, useEffect, useState } from 'react';
import { fetchJson } from '../../lib/features/fetchJson';
import { when } from './when';

function Reason({ reason }) {
  if (reason.kind === 'new') return reason.days ? `New ${reason.days} days ago` : 'New today';
  if (reason.kind === 'missed') {
    return (
      <>
        <span>Missed</span> <span translate="no">{reason.event}</span>
      </>
    );
  }
  return reason.days === null ? 'Has never visited' : `Last here ${reason.days} days ago`;
}

// One person, and what has been written about them. `send` posts for them.
export function Person({ name, row, send, onDelete }) {
  const [draft, setDraft] = useState('');
  const [busy, setBusy] = useState(false);
  const act = async (body) => {
    setBusy(true);
    const ok = await send(body);
    setBusy(false);
    return ok;
  };
  return (
    <li>
      <details>
        <summary>
          <span translate="no">{name}</span>{' '}
          <span className="pt-muted">
            {row.done ? '✓ ' : ''}
            {row.reasons.map((reason, i) => (
              <span key={i}>
                {i ? ' · ' : ''}
                <Reason reason={reason} />
              </span>
            ))}
          </span>
        </summary>
        <ul className="pt-list">
          {row.notes.map((n) => (
            <li key={n.id}>
              <span className="pt-muted">
                <strong translate="no">{n.name}</strong> {when(n.at)}
              </span>
              <p className="pt-text" translate="no">{n.text}</p>
              {n.mine === false ? null : (
                <button type="button" className="btn btn-ghost btn-sm" disabled={busy} onClick={() => onDelete(n.id)}>
                  Delete
                </button>
              )}
            </li>
          ))}
        </ul>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            act({ text: draft }).then((ok) => ok && setDraft(''));
          }}
        >
          <label className="pt-field">
            Private note
            <textarea className="input pt-textarea" rows={2} maxLength={2000} value={draft} onChange={(e) => setDraft(e.target.value)} />
          </label>
          <div className="pt-row">
            <button type="submit" className="btn btn-primary btn-sm" disabled={busy || !draft.trim()}>
              Save note
            </button>
            <button type="button" className="btn btn-ghost btn-sm" disabled={busy} onClick={() => act({ done: !row.done })}>
              {row.done ? 'Put back on the list' : 'We have been in touch'}
            </button>
          </div>
        </form>
      </details>
    </li>
  );
}

// On a group's page, for its leaders.
export default function FollowUp({ groupId }) {
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const load = useCallback(
    () =>
      fetchJson(`/api/follow-up?group=${encodeURIComponent(groupId)}`)
        .then(setData)
        .catch(() => {}),
    [groupId]
  );
  useEffect(() => {
    load();
  }, [load]);
  if (!data?.on) return null;
  const run = async (url, options) => {
    setError('');
    try {
      await fetchJson(url, options);
      await load();
      return true;
    } catch (err) {
      setError(err.message);
      return false;
    }
  };
  const open = data.people.filter((p) => !p.done);
  const done = data.people.filter((p) => p.done);
  const row = (p) => (
    <Person
      key={p.person}
      name={p.name}
      row={p}
      send={(body) => run('/api/follow-up', { method: 'POST', body: { group: groupId, person: p.person, ...body } })}
      onDelete={(note) => run(`/api/follow-up?${new URLSearchParams({ group: groupId, note })}`, { method: 'DELETE' })}
    />
  );
  return (
    <section className="card pt-card">
      <h2 className="pt-title">People to follow up</h2>
      <p className="pt-muted">Only leaders and the people who run the portal see this. Everyone is told on their activity page that it exists.</p>
      {open.length ? <ul className="pt-list">{open.map(row)}</ul> : <p>Nobody just now.</p>}
      {done.length ? (
        <details>
          <summary>Already in touch</summary>
          <ul className="pt-list">{done.map(row)}</ul>
        </details>
      ) : null}
      {data.unnamed ? <p className="pt-muted">{`${data.unnamed} not shown: they have not opened this page yet.`}</p> : null}
      {error ? <p className="pt-error">{error}</p> : null}
    </section>
  );
}
