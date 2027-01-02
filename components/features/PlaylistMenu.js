import { useState } from 'react';
import Link from 'next/link';
import { fetchJson } from '../../lib/features/fetchJson';

const FAVORITES = 'favorites';

// Puts the video being watched into the viewer's own lists. Nothing is asked
// for until it is opened.
export default function PlaylistMenu({ videoId }) {
  const [lists, setLists] = useState(null);
  const [name, setName] = useState('');
  const [error, setError] = useState('');
  const send = (body) => fetchJson('/api/playlists', { method: 'POST', body });
  const load = () =>
    fetchJson(`/api/playlists?video=${encodeURIComponent(videoId)}`)
      .then((data) =>
        setLists([
          { id: FAVORITES, title: 'Favorites', has: false, ...data.lists.find((l) => l.id === FAVORITES) },
          ...data.lists.filter((l) => l.id !== FAVORITES),
        ])
      )
      .catch((err) => setError(err.message));
  const toggle = async (list, on) => {
    const mark = (has) => setLists((all) => all.map((l) => (l.id === list.id ? { ...l, has } : l)));
    setError('');
    mark(on);
    try {
      await send({ id: list.id, video: videoId, on });
    } catch (err) {
      mark(!on);
      setError(err.message);
    }
  };
  const create = async (event) => {
    event.preventDefault();
    setError('');
    try {
      await send({ title: name, video: videoId });
      setName('');
      await load();
    } catch (err) {
      setError(err.message);
    }
  };
  return (
    <details
      className="card pt-card"
      onToggle={(event) => {
        if (event.currentTarget.open && !lists) load();
      }}
    >
      <summary>Add to a playlist</summary>
      {lists ? (
        <>
          <div className="pt-pick">
            {lists.map((l) => (
              <label key={l.id}>
                <input type="checkbox" checked={l.has} onChange={(e) => toggle(l, e.target.checked)} />
                <span translate={l.id === FAVORITES ? undefined : 'no'}>{l.title}</span>
              </label>
            ))}
          </div>
          <form className="pt-row" onSubmit={create}>
            <input className="input pt-grow" maxLength={80} aria-label="New playlist" placeholder="New playlist" value={name} onChange={(e) => setName(e.target.value)} />
            <button type="submit" className="btn btn-ghost btn-sm" disabled={!name.trim()}>
              Create
            </button>
          </form>
          <p>
            <Link href="/library" className="pt-link">
              My playlists
            </Link>
          </p>
        </>
      ) : error ? null : (
        <p className="pt-muted">Loading…</p>
      )}
      {error ? <p className="pt-error">{error}</p> : null}
    </details>
  );
}
