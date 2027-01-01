import { useCallback, useEffect, useState } from 'react';
import { fetchJson } from '../../../lib/features/fetchJson';

// Loads a list and offers it again after a change.
export function useLoaded(url) {
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const reload = useCallback(
    () =>
      fetchJson(url)
        .then((next) => {
          setData(next);
          setError('');
        })
        .catch((err) => setError(err.message)),
    [url]
  );
  useEffect(() => {
    reload();
  }, [reload]);
  return { data, error, reload };
}

// Runs a button's work, holding its busy state and what went wrong.
export function useAction() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const run = async (work) => {
    setBusy(true);
    setError('');
    try {
      return await work();
    } catch (err) {
      setError(err.message);
      return undefined;
    } finally {
      setBusy(false);
    }
  };
  return { busy, error, run };
}

export function Status({ loading, error }) {
  if (error) return <p className="pt-error">{error}</p>;
  return loading ? <p className="pt-muted">Loading…</p> : null;
}

export function Field({ label, children }) {
  return (
    <label className="pt-field">
      {label}
      {children}
    </label>
  );
}

export function VideoSelect({ videos, value, onChange, label = 'Video' }) {
  return (
    <Field label={label}>
      <select className="input" value={value} onChange={(e) => onChange(e.target.value)}>
        <option value="">Choose a video…</option>
        {videos.map((v) => (
          <option key={v.guid} value={v.guid}>
            {v.title}
          </option>
        ))}
      </select>
    </Field>
  );
}

// Choosing videos, in an order that can be changed.
export function VideoOrder({ videos, value, onChange }) {
  const [filter, setFilter] = useState('');
  const titles = new Map(videos.map((v) => [v.guid, v.title]));
  const matches = videos.filter((v) => v.title.toLowerCase().includes(filter.trim().toLowerCase())).slice(0, 100);
  const move = (from, to) => {
    const next = [...value];
    next.splice(to, 0, ...next.splice(from, 1));
    onChange(next);
  };
  return (
    <div>
      <Field label="Add videos">
        <input className="input" placeholder="Filter by title…" value={filter} onChange={(e) => setFilter(e.target.value)} />
      </Field>
      <div className="pt-pick" role="group" aria-label="Videos">
        {matches.map((v) => (
          <label key={v.guid}>
            <input
              type="checkbox"
              checked={value.includes(v.guid)}
              onChange={(e) => onChange(e.target.checked ? [...value, v.guid] : value.filter((id) => id !== v.guid))}
            />
            {v.title}
          </label>
        ))}
      </div>
      {value.length ? (
        <ol className="pt-list">
          {value.map((guid, i) => (
            <li key={guid} className="pt-row">
              <span className="pt-grow">
                {i + 1}. {titles.get(guid) || 'A video that is no longer available'}
              </span>
              <button type="button" className="btn btn-ghost btn-sm" disabled={i === 0} onClick={() => move(i, i - 1)} aria-label={`Move ${titles.get(guid) || 'video'} up`}>
                ↑
              </button>
              <button type="button" className="btn btn-ghost btn-sm" disabled={i === value.length - 1} onClick={() => move(i, i + 1)} aria-label={`Move ${titles.get(guid) || 'video'} down`}>
                ↓
              </button>
              <button type="button" className="btn btn-ghost btn-sm" onClick={() => onChange(value.filter((id) => id !== guid))} aria-label={`Take out ${titles.get(guid) || 'video'}`}>
                Take out
              </button>
            </li>
          ))}
        </ol>
      ) : null}
    </div>
  );
}

export function GroupPick({ groups, value, onChange, label }) {
  return (
    <div className="pt-field" role="group" aria-label={label}>
      <span>{label}</span>
      {groups.length ? (
        <div className="pt-pick">
          {groups.map((g) => (
            <label key={g.id}>
              <input
                type="checkbox"
                checked={value.includes(g.id)}
                onChange={(e) => onChange(e.target.checked ? [...value, g.id] : value.filter((id) => id !== g.id))}
              />
              {g.name} ({g.size})
            </label>
          ))}
        </div>
      ) : (
        <span className="pt-muted">There are no groups yet.</span>
      )}
    </div>
  );
}

// An instant as a datetime-local input wants it, and back. Both in the admin's
// own time zone.
export function toLocalInput(iso) {
  if (!iso) return '';
  const at = new Date(iso);
  return new Date(at.getTime() - at.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
}
export const fromLocalInput = (value) => (value ? new Date(value).toISOString() : '');
