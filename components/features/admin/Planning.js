// The Tools tab's planning sections: series, required viewing, live events.
import { useState } from 'react';
import { fetchJson } from '../../../lib/features/fetchJson';
import { when } from '../when';
import { Field, fromLocalInput, GroupPick, Status, toLocalInput, useAction, useLoaded, VideoOrder, VideoSelect } from './shared';

// A list of things that are made, edited and deleted in one form.
function Editor({ url, listKey, blank, toForm = (item) => item, toBody = (form) => form, describe, noun, children, extra }) {
  const { data, error, reload } = useLoaded(url);
  const { busy, error: failed, run } = useAction();
  const [form, setForm] = useState(null);
  const save = (event) => {
    event.preventDefault();
    run(async () => {
      await fetchJson(url, { method: 'POST', body: toBody(form) });
      setForm(null);
      await reload();
    });
  };
  const remove = (item) => {
    if (!window.confirm(`Delete "${item.title}"? This cannot be undone.`)) return;
    run(async () => {
      await fetchJson(`${url}?id=${encodeURIComponent(item.id)}`, { method: 'DELETE' });
      await reload();
    });
  };
  const items = data?.[listKey] || [];
  if (form) {
    const set = (patch) => setForm((f) => ({ ...f, ...patch }));
    return (
      <form className="pt-form" onSubmit={save}>
        <Field label="Title">
          <input className="input" maxLength={120} required value={form.title} onChange={(e) => set({ title: e.target.value })} />
        </Field>
        {children(form, set)}
        <div className="pt-row pt-gap">
          <button type="submit" className="btn btn-primary btn-sm" disabled={busy}>
            {busy ? 'Saving…' : 'Save'}
          </button>
          <button type="button" className="btn btn-ghost btn-sm" onClick={() => setForm(null)}>
            Cancel
          </button>
        </div>
        {failed ? <p className="pt-error">{failed}</p> : null}
      </form>
    );
  }
  return (
    <div>
      <button type="button" className="btn btn-primary btn-sm" onClick={() => setForm(blank)}>
        New {noun}
      </button>
      <Status loading={!data} error={error || failed} />
      {data && !items.length ? <p className="pt-muted">None yet.</p> : null}
      <ul className="pt-list">
        {items.map((item) => (
          <li key={item.id}>
            <div className="pt-row">
              <span className="pt-grow">
                <strong>{item.title}</strong> <span className="pt-muted">{describe(item)}</span>
              </span>
              <button type="button" className="btn btn-ghost btn-sm" onClick={() => setForm({ ...blank, ...toForm(item) })} aria-label={`Edit ${item.title}`}>
                Edit
              </button>
              <button type="button" className="btn btn-ghost btn-sm" disabled={busy} onClick={() => remove(item)} aria-label={`Delete ${item.title}`}>
                Delete
              </button>
            </div>
            {extra ? extra(item) : null}
          </li>
        ))}
      </ul>
    </div>
  );
}

export function Series({ videos }) {
  return (
    <>
      <p className="pt-muted">
        Videos in an order. Each person sees the ones they can watch, and is offered the next when one ends.
      </p>
      <Editor
        url="/api/admin/series"
        listKey="series"
        noun="series"
        blank={{ title: '', description: '', videoIds: [] }}
        describe={(s) => `${s.videoIds.length} ${s.videoIds.length === 1 ? 'video' : 'videos'}`}
      >
        {(form, set) => (
          <>
            <Field label="Description (optional)">
              <textarea className="input" rows={3} maxLength={1000} value={form.description} onChange={(e) => set({ description: e.target.value })} />
            </Field>
            <VideoOrder videos={videos} value={form.videoIds} onChange={(videoIds) => set({ videoIds })} />
          </>
        )}
      </Editor>
    </>
  );
}

const STATES = { finished: '✓ Finished', none: 'Not started', hidden: 'Cannot watch it' };

function Report({ id }) {
  const { data, error } = useLoaded(`/api/admin/required?id=${encodeURIComponent(id)}`);
  const report = data?.report;
  if (!report) return <Status loading error={error} />;
  const done = report.members.filter((m) => m.done).length;
  return (
    <div>
      <p>
        {done} of {report.members.length} finished.
        {report.left ? ` ${report.left} more people are not shown.` : ''}
      </p>
      {report.members.length ? (
        <div className="pt-scroll">
          <table className="pt-table">
            <thead>
              <tr>
                <th>Person</th>
                {report.videos.map((v) => (
                  <th key={v.guid}>{v.title}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {report.members.map((m) => (
                <tr key={m.email}>
                  <td>{m.email}</td>
                  {m.videos ? (
                    m.videos.map((v) => <td key={v.guid}>{STATES[v.state] || `${v.percent}% played`}</td>)
                  ) : (
                    <td colSpan={report.videos.length}>{m.problem}</td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : null}
    </div>
  );
}

export function Required({ videos, groups }) {
  const [open, setOpen] = useState(null);
  const names = new Map(groups.map((g) => [g.id, g.name]));
  return (
    <>
      <p className="pt-muted">
        Ask groups to finish videos by a date. It appears on their homepage and in the weekly email, and does not give
        anyone access to a video.
      </p>
      <Editor
        url="/api/admin/required"
        listKey="required"
        noun="required viewing"
        blank={{ title: '', note: '', due: '', groupIds: [], videoIds: [] }}
        toForm={(item) => ({ ...item, due: item.due || '' })}
        describe={(item) =>
          [item.due ? `due ${item.due}` : 'no due date', item.groupIds.map((id) => names.get(id) || 'a deleted group').join(', ')].join(' · ')
        }
        extra={(item) => (
          <>
            <button type="button" className="btn btn-ghost btn-sm" aria-expanded={open === item.id} onClick={() => setOpen(open === item.id ? null : item.id)}>
              {open === item.id ? 'Hide progress' : 'Who has finished?'}
            </button>
            {open === item.id ? <Report id={item.id} /> : null}
          </>
        )}
      >
        {(form, set) => (
          <>
            <Field label="Note for them (optional)">
              <textarea className="input" rows={2} maxLength={500} value={form.note} onChange={(e) => set({ note: e.target.value })} />
            </Field>
            <Field label="Due date (optional)">
              <input className="input" type="date" value={form.due} onChange={(e) => set({ due: e.target.value })} />
            </Field>
            <GroupPick label="Groups" groups={groups} value={form.groupIds} onChange={(groupIds) => set({ groupIds })} />
            <VideoOrder videos={videos} value={form.videoIds} onChange={(videoIds) => set({ videoIds })} />
          </>
        )}
      </Editor>
    </>
  );
}

function TellPeople({ event }) {
  const { busy, error, run } = useAction();
  const [told, setTold] = useState(false);
  if (Date.parse(event.endsAt || event.startsAt) < new Date()) return null;
  const tell = () => {
    if (!window.confirm(`Send a notification about "${event.title}" to everyone it is for, now?`)) return;
    run(async () => {
      await fetchJson('/api/admin/live', { method: 'POST', body: { id: event.id, tell: true } });
      setTold(true);
    });
  };
  return (
    <>
      <button type="button" className="btn btn-ghost btn-sm" disabled={busy || told} onClick={tell}>
        {told ? 'Sent' : 'Tell people now'}
      </button>
      <Status error={error} />
    </>
  );
}

export function LiveEvents({ videos, groups }) {
  return (
    <>
      <p className="pt-muted">
        Stream from YouTube, Vimeo, Cloudflare Stream or bunny.net, and it plays here for the people you choose. The
        address is shown only to them, and only from 15 minutes before the start. Keeping the stream itself private is up
        to that service, so make it unlisted or limit it to this site&apos;s address.
      </p>
      <Editor
        url="/api/admin/live"
        listKey="events"
        noun="live event"
        blank={{ title: '', description: '', startsAt: '', endsAt: '', embedUrl: '', groupIds: [], chat: false, recordingId: '' }}
        toForm={(e) => ({ ...e, startsAt: toLocalInput(e.startsAt), endsAt: toLocalInput(e.endsAt), recordingId: e.recordingId || '' })}
        toBody={(f) => ({ ...f, startsAt: fromLocalInput(f.startsAt), endsAt: fromLocalInput(f.endsAt) })}
        describe={(e) => when(e.startsAt)}
        extra={(e) => <TellPeople event={e} />}
      >
        {(form, set) => (
          <>
            <Field label="Description (optional)">
              <textarea className="input" rows={3} maxLength={1000} value={form.description} onChange={(e) => set({ description: e.target.value })} />
            </Field>
            <Field label="Starts (your time)">
              <input className="input" type="datetime-local" required value={form.startsAt} onChange={(e) => set({ startsAt: e.target.value })} />
            </Field>
            <Field label="Ends (optional; six hours after the start if left out)">
              <input className="input" type="datetime-local" value={form.endsAt} onChange={(e) => set({ endsAt: e.target.value })} />
            </Field>
            <Field label="Stream address">
              <input className="input" type="url" required placeholder="https://www.youtube.com/live/…" value={form.embedUrl} onChange={(e) => set({ embedUrl: e.target.value })} />
            </Field>
            <GroupPick label="Who it is for (nobody chosen means everyone)" groups={groups} value={form.groupIds} onChange={(groupIds) => set({ groupIds })} />
            <label className="pt-check">
              <input type="checkbox" checked={form.chat} onChange={(e) => set({ chat: e.target.checked })} />
              <span>
                Chat beside the player
                <span className="pt-muted">Anyone who can moderate comments can delete messages. It is deleted after a month.</span>
              </span>
            </label>
            <VideoSelect videos={videos} label="Recording, once there is one" value={form.recordingId} onChange={(recordingId) => set({ recordingId })} />
          </>
        )}
      </Editor>
    </>
  );
}
