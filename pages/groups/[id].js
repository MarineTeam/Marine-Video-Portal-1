import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import PortalShell from '../../components/PortalShell';
import { GroupTogether } from '../../components/features/Together';
import FollowUp from '../../components/features/FollowUp';
import { when } from '../../components/features/when';
import { fetchJson } from '../../lib/features/fetchJson';
import { withMonitorPage } from '../../lib/monitor';
import { pageViewer } from '../../lib/portal';
import { watchHref } from '../../lib/watchPath';

async function gssp(context) {
  const page = await pageViewer(context);
  return page.props ? { props: { ...page.props, id: String(context.params.id) } } : page;
}

export const getServerSideProps = withMonitorPage(gssp);

export default function Group({ id, ...shell }) {
  const [group, setGroup] = useState(null);
  const [error, setError] = useState('');
  const [draft, setDraft] = useState('');
  const [note, setNote] = useState(null); // being edited, or null
  const [busy, setBusy] = useState(false);
  const load = useCallback(
    () =>
      fetchJson(`/api/groups?id=${encodeURIComponent(id)}`)
        .then((data) => setGroup(data.group))
        .catch((err) => setError(err.message === 'Not found' ? 'There is no group page here for you.' : err.message)),
    [id]
  );
  useEffect(() => {
    load();
  }, [load]);
  const act = async (work) => {
    setBusy(true);
    setError('');
    try {
      await work();
      await load();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };
  const send = (body) => fetchJson('/api/groups', { method: 'POST', body: { id, ...body } });
  return (
    <PortalShell {...shell} title={group?.name || 'Group'}>
      <p>
        <Link href="/groups" className="pt-link">
          My groups
        </Link>
      </p>
      {error ? <p className="pt-error">{error}</p> : null}
      {!group && !error ? <p className="pt-muted">Loading…</p> : null}
      {group ? (
        <div className="pt-stack">
          {group.note || group.leader ? (
            <section className="card pt-card">
              <h2 className="pt-title">From your leader</h2>
              {note === null ? (
                <>
                  <p className="pt-text">{group.note}</p>
                  {group.leader ? (
                    <button type="button" className="btn btn-ghost btn-sm" onClick={() => setNote(group.note)}>
                      Edit the note
                    </button>
                  ) : null}
                </>
              ) : (
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    act(async () => {
                      await send({ note });
                      setNote(null);
                    });
                  }}
                >
                  <textarea className="input pt-textarea pt-wide" rows={5} maxLength={2000} aria-label="Note" value={note} onChange={(e) => setNote(e.target.value)} />
                  <button type="submit" className="btn btn-primary btn-sm" disabled={busy}>
                    Save
                  </button>
                </form>
              )}
            </section>
          ) : null}
          {group.required.map((item) => (
            <section key={item.id} className="card pt-card">
              <h2 className="pt-title" translate="no">
                {item.title}
              </h2>
              <ul className="pt-list">
                {item.videos.map((v) => (
                  <li key={v.guid} className="pt-row">
                    <Link href={watchHref(v.guid)} className="pt-link pt-grow" translate="no">
                      {v.title}
                    </Link>
                    <span className="pt-muted">{v.finished ? '✓ Finished' : ''}</span>
                  </li>
                ))}
              </ul>
            </section>
          ))}
          <GroupTogether groupId={id} />
          {group.playlists.length ? (
            <section className="card pt-card">
              <h2 className="pt-title">Shared playlists</h2>
              <ul className="pt-list">
                {group.playlists.map((p) => (
                  <li key={p.id} className="pt-row">
                    <Link href={`/library#${p.id}`} className="pt-link pt-grow" translate="no">
                      {p.title}
                    </Link>
                    <span className="pt-muted" translate="no">
                      {p.by}
                    </span>
                  </li>
                ))}
              </ul>
            </section>
          ) : null}
          {group.members ? (
            <section className="card pt-card">
              <h2 className="pt-title">How everyone is getting on</h2>
              <p className="pt-muted">Only leaders see this. It is what each person’s browser reported.</p>
              <ul className="pt-list">
                {group.members.map((m, i) => (
                  <li key={i} className="pt-row">
                    <span className="pt-grow" translate="no">
                      {m.name}
                    </span>
                    <span className="pt-muted">
                      {m.total ? (
                        <>
                          {m.finished} of {m.total} watched
                        </>
                      ) : (
                        'Nothing to watch'
                      )}
                    </span>
                  </li>
                ))}
              </ul>
              {group.unnamed ? (
                <p className="pt-muted">
                  {group.unnamed} not shown: they have not opened this page yet.
                </p>
              ) : null}
            </section>
          ) : null}
          {group.leader ? <FollowUp groupId={id} /> : null}
          <section className="card pt-card">
            <h2 className="pt-title">Discussion</h2>
            <p className="pt-muted">Only this group sees what is written here.</p>
            <ul className="pt-list">
              {group.posts.map((p) => (
                <li key={p.id}>
                  <span className="pt-muted">
                    <strong translate="no">{p.name}</strong> {when(p.at)}
                  </span>
                  <p className="pt-text">{p.text}</p>
                  {p.canDelete ? (
                    <button
                      type="button"
                      className="btn btn-ghost btn-sm"
                      disabled={busy}
                      onClick={() => act(() => fetchJson(`/api/groups?${new URLSearchParams({ id, post: p.id })}`, { method: 'DELETE' }))}
                    >
                      Delete
                    </button>
                  ) : null}
                </li>
              ))}
            </ul>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                act(async () => {
                  await send({ text: draft });
                  setDraft('');
                });
              }}
            >
              <label className="pt-field">
                Say something to the group
                <textarea className="input pt-textarea" rows={3} maxLength={2000} value={draft} onChange={(e) => setDraft(e.target.value)} />
              </label>
              <button type="submit" className="btn btn-primary btn-sm" disabled={busy || !draft.trim()}>
                Post
              </button>
            </form>
          </section>
        </div>
      ) : null}
    </PortalShell>
  );
}
