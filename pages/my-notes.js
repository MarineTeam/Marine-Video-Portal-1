import { useEffect, useState } from 'react';
import Link from 'next/link';
import PortalShell from '../components/PortalShell';
import { fetchJson } from '../lib/features/fetchJson';
import { clock } from '../lib/features/util';
import { withMonitorPage } from '../lib/monitor';
import { pageViewer } from '../lib/portal';
import { watchHref } from '../lib/watchPath';

export const getServerSideProps = withMonitorPage(pageViewer);

export default function MyNotesPage(shell) {
  const [videos, setVideos] = useState(null);
  const [error, setError] = useState('');
  useEffect(() => {
    fetchJson('/api/my-notes')
      .then((data) => setVideos(data.videos))
      .catch((err) => setError(err.message));
  }, []);

  const remove = async (guid, id) => {
    setError('');
    try {
      await fetchJson(`/api/my-notes?${new URLSearchParams({ video: guid, id })}`, { method: 'DELETE' });
      setVideos((list) =>
        list
          .map((v) => (v.guid === guid ? { ...v, notes: v.notes.filter((n) => n.id !== id) } : v))
          .filter((v) => v.notes.length)
      );
    } catch (err) {
      setError(err.message);
    }
  };

  return (
    <PortalShell {...shell} title="My notes">
      <p className="pt-muted">Only you can see these.</p>
      {error ? <p className="pt-error">{error}</p> : null}
      {videos === null && !error ? <p className="pt-muted">Loading…</p> : null}
      {videos?.length === 0 ? <p>You have no notes yet. Open a video and choose My notes to write one.</p> : null}
      <div className="pt-stack">
        {(videos || []).map((video) => (
          <section key={video.guid} className="card pt-card">
            <h2 className="pt-title">{video.title || 'A video that is no longer available to you'}</h2>
            <ul className="pt-list">
              {video.notes.map((note) => (
                <li key={note.id} className="pt-note">
                  {video.title ? (
                    <Link href={`${watchHref(video.guid)}?t=${note.at}`} className="pt-at">
                      {clock(note.at)}
                    </Link>
                  ) : (
                    <span className="pt-muted">{clock(note.at)}</span>
                  )}
                  <span className="pt-text">{note.text}</span>
                  <button
                    type="button"
                    className="btn btn-ghost btn-sm"
                    aria-label={`Delete the note at ${clock(note.at)}`}
                    onClick={() => remove(video.guid, note.id)}
                  >
                    Delete
                  </button>
                </li>
              ))}
            </ul>
          </section>
        ))}
      </div>
    </PortalShell>
  );
}
