// The Tools tab's group pages and listening settings.
import { useState } from 'react';
import { fetchJson } from '../../../lib/features/fetchJson';
import { Status, useAction, useLoaded } from './shared';

export function GroupSpaces() {
  const { data, error, reload } = useLoaded('/api/admin/groupspaces');
  const { busy, error: failed, run } = useAction();
  const [editing, setEditing] = useState(null); // { id, leaders }
  const [other, setOther] = useState('');
  if (!data) return <Status loading error={error} />;
  const save = (id, leaders) =>
    run(async () => {
      const list = other.trim() ? [...leaders, other.trim()] : leaders;
      await fetchJson('/api/admin/groupspaces', { method: 'POST', body: { id, leaders: list } });
      setEditing(null);
      setOther('');
      await reload();
    });
  const close = (g) => {
    if (!window.confirm(`Close the page for ${g.name}? Everything written on it is deleted for good.`)) return;
    run(async () => {
      await fetchJson(`/api/admin/groupspaces?id=${encodeURIComponent(g.id)}`, { method: 'DELETE' });
      await reload();
    });
  };
  return (
    <>
      <p className="pt-muted">
        A page only the group’s members see: a note from its leader, what it has been asked to watch, and a discussion. A
        leader also sees, by name and never by address, how much each member has watched, and can delete posts.
      </p>
      <Status error={error || failed} />
      {data.groups.length ? null : <p>There are no groups yet.</p>}
      <ul className="pt-list">
        {data.groups.map((g) => (
          <li key={g.id}>
            <div className="pt-row">
              <span className="pt-grow">
                <strong>{g.name}</strong>{' '}
                <span className="pt-muted">{g.open ? (g.leaders.length ? `led by ${g.leaders.join(', ')}` : 'open, with no leader') : 'no page'}</span>
              </span>
              <button type="button" className="btn btn-ghost btn-sm" disabled={busy} onClick={() => setEditing({ id: g.id, leaders: g.leaders })}>
                {g.open ? 'Leaders' : 'Open a page'}
              </button>
              {g.open ? (
                <button type="button" className="btn btn-ghost btn-sm" disabled={busy} onClick={() => close(g)}>
                  Close it
                </button>
              ) : null}
            </div>
            {editing?.id === g.id ? (
              <div>
                <div className="pt-pick" role="group" aria-label="Leaders">
                  {[...new Set([...g.members, ...editing.leaders])].map((email) => (
                    <label key={email}>
                      <input
                        type="checkbox"
                        checked={editing.leaders.includes(email)}
                        onChange={(e) =>
                          setEditing({ ...editing, leaders: e.target.checked ? [...editing.leaders, email] : editing.leaders.filter((x) => x !== email) })
                        }
                      />
                      {email}
                    </label>
                  ))}
                </div>
                <div className="pt-row">
                  <input className="input pt-grow" type="email" aria-label="Another leader" placeholder="Someone outside the group (their email)" value={other} onChange={(e) => setOther(e.target.value)} />
                  <button type="button" className="btn btn-primary btn-sm" disabled={busy} onClick={() => save(g.id, editing.leaders)}>
                    Save
                  </button>
                  <button type="button" className="btn btn-ghost btn-sm" onClick={() => setEditing(null)}>
                    Cancel
                  </button>
                </div>
              </div>
            ) : null}
          </li>
        ))}
      </ul>
    </>
  );
}

export function Listening() {
  const { data, error, reload } = useLoaded('/api/admin/listening');
  const { busy, error: failed, run } = useAction();
  if (!data) return <Status loading error={error} />;
  const save = (patch) =>
    run(async () => {
      await fetchJson('/api/admin/listening', { method: 'POST', body: { listen: data.listen, downloads: data.downloads, ...patch } });
      await reload();
    });
  return (
    <>
      <p className="pt-muted">
        Both are off until you choose. Listening gives a viewer’s browser a file address that works for four hours, for
        anyone who has it. Saving puts a copy on their device, and a copy can be kept or passed on. The watermark is not in
        either.
      </p>
      <label className="pt-check">
        <input type="checkbox" checked={data.listen} disabled={busy} onChange={(e) => save({ listen: e.target.checked })} />
        <span>Let viewers listen with the screen off</span>
      </label>
      <label className="pt-field">
        Saving for offline
        <select className="input" value={data.downloads} disabled={busy} onChange={(e) => save({ downloads: e.target.value })}>
          <option value="off">Not allowed</option>
          <option value="audio">Sound only</option>
          <option value="video">Video</option>
        </select>
      </label>
      <p className="pt-muted">
        {data.audioFiles
          ? `${data.converted} videos have a true audio file. The rest use the smallest video file until theirs is made.`
          : 'No audio files are set up, so these use the smallest video file, which is a much larger download. The README says how to add them.'}
      </p>
      <Status error={error || failed} />
    </>
  );
}
