import { useCallback, useEffect, useState } from 'react';
import PortalShell from '../components/PortalShell';
import { when } from '../components/features/when';
import { fetchJson } from '../lib/features/fetchJson';
import { withMonitorPage } from '../lib/monitor';
import { pageViewer } from '../lib/portal';

export const getServerSideProps = withMonitorPage(pageViewer);

function Ask({ groups, onDone }) {
  const [form, setForm] = useState({ text: '', group: '', anon: false });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const send = async (event) => {
    event.preventDefault();
    setBusy(true);
    setError('');
    try {
      await fetchJson('/api/prayer', { method: 'POST', body: form });
      setForm({ text: '', group: form.group, anon: false });
      await onDone();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };
  return (
    <form className="card pt-card" onSubmit={send}>
      <label className="pt-field">
        What would you like prayer for?
        <textarea className="input pt-textarea" rows={3} maxLength={1000} value={form.text} onChange={(e) => setForm({ ...form, text: e.target.value })} />
      </label>
      <label className="pt-field">
        Who can read it
        <select className="input" value={form.group} onChange={(e) => setForm({ ...form, group: e.target.value })}>
          <option value="">Everyone here</option>
          {groups.map((g) => (
            <option key={g.id} value={g.id} translate="no">
              {g.name}
            </option>
          ))}
        </select>
      </label>
      <label className="pt-check">
        <input type="checkbox" checked={form.anon} onChange={(e) => setForm({ ...form, anon: e.target.checked })} />
        <span>
          Without my name
          <span className="pt-muted">Your name is not shown to anyone here. The portal still keeps a record of who wrote it, so that you can delete it.</span>
        </span>
      </label>
      <button type="submit" className="btn btn-primary btn-sm" disabled={busy || !form.text.trim()}>
        Ask for prayer
      </button>
      {error ? <p className="pt-error">{error}</p> : null}
    </form>
  );
}

function Prayer({ prayer, moderator, act }) {
  const [answer, setAnswer] = useState(null);
  const post = (body) => act(() => fetchJson('/api/prayer', { method: 'POST', body: { id: prayer.id, ...body } }));
  return (
    <section className="card pt-card">
      <p className="pt-muted">
        {prayer.name ? <strong translate="no">{prayer.name}</strong> : <strong>Someone</strong>} <span>{when(prayer.at)}</span>{' '}
        {prayer.group ? <span className="pt-chip" translate="no">{prayer.group}</span> : null}
      </p>
      <p className="pt-text" translate="no">{prayer.text}</p>
      {prayer.answer ? (
        <div>
          <strong>Answered</strong>
          <p className="pt-text" translate="no">{prayer.answer}</p>
        </div>
      ) : null}
      {prayer.reported ? <p className="pt-error">Someone reported this.</p> : null}
      <div className="pt-row">
        {prayer.mine ? null : (
          <button type="button" className={`btn btn-sm ${prayer.prayed ? 'btn-ghost' : 'btn-primary'}`} aria-pressed={prayer.prayed} onClick={() => post({ prayed: !prayer.prayed })}>
            {prayer.prayed ? '✓ I prayed' : 'I prayed'}
          </button>
        )}
        <span className="pt-muted">{prayer.count === 1 ? '1 person has prayed' : `${prayer.count} people have prayed`}</span>
        {prayer.mine && answer === null ? (
          <button type="button" className="btn btn-ghost btn-sm" onClick={() => setAnswer(prayer.answer)}>
            {prayer.answer ? 'Change the answer' : 'Share an answer'}
          </button>
        ) : null}
        {prayer.reported ? (
          <button type="button" className="btn btn-ghost btn-sm" onClick={() => post({ keep: true })}>
            It is fine
          </button>
        ) : null}
        {prayer.mine || moderator ? (
          <button
            type="button"
            className="btn btn-ghost btn-sm"
            onClick={() => window.confirm('Delete this request?') && act(() => fetchJson(`/api/prayer?id=${prayer.id}`, { method: 'DELETE' }))}
          >
            Delete
          </button>
        ) : (
          <button type="button" className="btn btn-ghost btn-sm" onClick={() => window.confirm('Report this to the people who run the portal?') && post({ report: true })}>
            Report
          </button>
        )}
      </div>
      {answer !== null ? (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            post({ answer }).then(() => setAnswer(null));
          }}
        >
          <label className="pt-field">
            How was it answered?
            <textarea className="input pt-textarea" rows={2} maxLength={1000} value={answer} onChange={(e) => setAnswer(e.target.value)} />
          </label>
          <div className="pt-row">
            <button type="submit" className="btn btn-primary btn-sm">
              Save
            </button>
            <button type="button" className="btn btn-ghost btn-sm" onClick={() => setAnswer(null)}>
              Cancel
            </button>
          </div>
        </form>
      ) : null}
    </section>
  );
}

export default function PrayerWall(shell) {
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const load = useCallback(
    () =>
      fetchJson('/api/prayer')
        .then(setData)
        .catch((err) => setError(err.message)),
    []
  );
  useEffect(() => {
    load();
  }, [load]);
  const act = async (work) => {
    setError('');
    try {
      await work();
      await load();
    } catch (err) {
      setError(err.message);
    }
  };
  return (
    <PortalShell {...shell} title="Prayer">
      {error ? <p className="pt-error">{error}</p> : null}
      {!data && !error ? <p className="pt-muted">Loading…</p> : null}
      {data && !data.on ? <p>The prayer wall is not open here.</p> : null}
      {data?.on ? (
        <div className="pt-stack">
          <Ask groups={data.groups} onDone={load} />
          {data.prayers.length ? null : <p>Nobody has asked for prayer yet.</p>}
          {data.prayers.map((p) => (
            <Prayer key={p.id} prayer={p} moderator={data.moderator} act={act} />
          ))}
        </div>
      ) : null}
    </PortalShell>
  );
}
