import { useCallback, useEffect, useState } from 'react';
import PortalShell from '../components/PortalShell';
import Picks from '../components/features/Picks';
import VideoGrid from '../components/features/VideoGrid';
import { fetchJson } from '../lib/features/fetchJson';
import { withMonitorPage } from '../lib/monitor';
import { pageViewer } from '../lib/portal';

export const getServerSideProps = withMonitorPage(pageViewer);

const FAVORITES = 'favorites';

function Edit({ list, groups, send, onDone }) {
  const [title, setTitle] = useState(list.title);
  const [group, setGroup] = useState(list.group?.id || '');
  const [videos, setVideos] = useState(list.videos);
  const move = (from, to) =>
    setVideos((all) => {
      const next = [...all];
      next.splice(to, 0, ...next.splice(from, 1));
      return next;
    });
  const save = (event) => {
    event.preventDefault();
    const body = { id: list.id, title, group, videoIds: videos.map((v) => v.guid) };
    send(() => fetchJson('/api/playlists', { method: 'POST', body })).then((ok) => ok && onDone());
  };
  const remove = () =>
    send(() => fetchJson(`/api/playlists?id=${encodeURIComponent(list.id)}`, { method: 'DELETE' })).then((ok) => ok && onDone());
  return (
    <form className="pt-form" onSubmit={save}>
      {list.id === FAVORITES ? null : (
        <label className="pt-field">
          Name
          <input className="input" required maxLength={80} value={title} onChange={(e) => setTitle(e.target.value)} />
        </label>
      )}
      {groups.length ? (
        <label className="pt-field">
          Share with a group
          <select className="input" value={group} onChange={(e) => setGroup(e.target.value)}>
            <option value="">Only me</option>
            {groups.map((g) => (
              <option key={g.id} value={g.id} translate="no">
                {g.name}
              </option>
            ))}
          </select>
        </label>
      ) : null}
      {group ? <p className="pt-muted">They see the list and your name, and only the videos they can already watch.</p> : null}
      <ol className="pt-list">
        {videos.map((v, i) => (
          <li key={v.guid} className="pt-row">
            <span className="pt-grow" translate="no">
              {v.title}
            </span>
            <button type="button" className="btn btn-ghost btn-sm" aria-label="Move up" disabled={!i} onClick={() => move(i, i - 1)}>
              ↑
            </button>
            <button type="button" className="btn btn-ghost btn-sm" aria-label="Move down" disabled={i === videos.length - 1} onClick={() => move(i, i + 1)}>
              ↓
            </button>
            <button type="button" className="btn btn-ghost btn-sm" onClick={() => setVideos((all) => all.filter((x) => x !== v))}>
              Remove
            </button>
          </li>
        ))}
      </ol>
      <div className="pt-row">
        <button type="submit" className="btn btn-primary btn-sm">
          Save
        </button>
        <button type="button" className="btn btn-ghost btn-sm" onClick={onDone}>
          Cancel
        </button>
        <button type="button" className="btn btn-ghost btn-sm" onClick={remove}>
          Delete this playlist
        </button>
      </div>
    </form>
  );
}

export default function Library(shell) {
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [name, setName] = useState('');
  const [editing, setEditing] = useState('');
  const load = useCallback(
    () =>
      fetchJson('/api/playlists')
        .then(setData)
        .catch((err) => setError(err.message)),
    []
  );
  useEffect(() => {
    load();
  }, [load]);
  // A link from a group's page names the list, which is not there until now.
  const ready = Boolean(data);
  useEffect(() => {
    const id = window.location.hash.slice(1);
    if (ready && id) document.getElementById(id)?.scrollIntoView();
  }, [ready]);
  const send = async (work) => {
    setError('');
    try {
      await work();
      await load();
      return true;
    } catch (err) {
      setError(err.message);
      return false;
    }
  };
  const create = async (event) => {
    event.preventDefault();
    if (await send(() => fetchJson('/api/playlists', { method: 'POST', body: { title: name } }))) setName('');
  };
  return (
    <PortalShell {...shell} title="My playlists">
      <p className="pt-muted">Add a video from its page, with “Add to a playlist”. What you saved with “Save” is in My list, on the homepage.</p>
      <form className="pt-row" onSubmit={create}>
        <input className="input pt-grow" maxLength={80} aria-label="New playlist" placeholder="New playlist" value={name} onChange={(e) => setName(e.target.value)} />
        <button type="submit" className="btn btn-primary btn-sm" disabled={!name.trim()}>
          Create
        </button>
      </form>
      {error ? <p className="pt-error">{error}</p> : null}
      {!data && !error ? <p className="pt-muted">Loading…</p> : null}
      <div className="pt-stack">
        {(data?.mine || []).map((list) => (
          <section key={list.id} id={list.id}>
            <div className="pt-row pt-gap">
              <h2 className="pt-title pt-grow" translate={list.id === FAVORITES ? undefined : 'no'}>
                {list.title}
              </h2>
              {list.group ? (
                <span className="pt-muted">
                  <span>Shared with</span> <span translate="no">{list.group.name}</span>
                </span>
              ) : null}
              {editing === list.id ? null : (
                <button type="button" className="btn btn-ghost btn-sm" onClick={() => setEditing(list.id)}>
                  Edit
                </button>
              )}
            </div>
            {editing === list.id ? (
              <Edit list={list} groups={data.groups} send={send} onDone={() => setEditing('')} />
            ) : list.videos.length ? (
              <VideoGrid videos={list.videos} />
            ) : (
              <p className="pt-muted">Nothing in it yet.</p>
            )}
            {list.hidden ? <p className="pt-muted">{list.hidden} more cannot be watched right now.</p> : null}
          </section>
        ))}
        {(data?.shared || []).map((list) => (
          <section key={list.id} id={list.id}>
            <div className="pt-row pt-gap">
              <h2 className="pt-title pt-grow" translate="no">
                {list.title}
              </h2>
              <span className="pt-muted">
                <span>Shared by</span> <span translate="no">{[list.by, list.group?.name].filter(Boolean).join(' · ')}</span>
              </span>
            </div>
            <VideoGrid videos={list.videos} />
          </section>
        ))}
        <Picks most={12} />
      </div>
    </PortalShell>
  );
}
