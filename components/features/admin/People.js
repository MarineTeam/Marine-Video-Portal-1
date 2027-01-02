// The Tools tab's sections about people: serving, follow-up, prayer.
import { useState } from 'react';
import Link from 'next/link';
import { fetchJson } from '../../../lib/features/fetchJson';
import { Person } from '../FollowUp';
import { when } from '../when';
import { Field, Status, useAction, useLoaded } from './shared';

const STATES = { asked: 'asked', yes: '✓ yes', no: '✗ cannot' };

function Roles({ event, roles, others, onDone }) {
  const { busy, error, run } = useAction();
  const [rows, setRows] = useState(roles.length ? roles : [{ name: '', need: 1 }]);
  const [from, setFrom] = useState('');
  const save = (body) =>
    run(async () => {
      await fetchJson('/api/admin/rota', { method: 'POST', body: { event, ...body } });
      await onDone();
    });
  const change = (i, patch) => setRows(rows.map((row, n) => (n === i ? { ...row, ...patch } : row)));
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        save({ roles: rows });
      }}
    >
      {rows.map((row, i) => (
        <div key={i} className="pt-row">
          <input className="input pt-grow" aria-label={`Role ${i + 1}`} placeholder="Welcome team" maxLength={60} value={row.name} onChange={(e) => change(i, { name: e.target.value })} />
          <label className="pt-row">
            needs
            <input className="input pt-time" type="number" min={1} max={200} value={row.need} onChange={(e) => change(i, { need: e.target.value })} />
          </label>
        </div>
      ))}
      <p className="pt-muted">Clear a role’s name to take it away, with everyone in it.</p>
      <div className="pt-row">
        <button type="button" className="btn btn-ghost btn-sm" onClick={() => setRows([...rows, { name: '', need: 1 }])}>
          Add a role
        </button>
        <button type="submit" className="btn btn-primary btn-sm" disabled={busy}>
          Save the roles
        </button>
        {!roles.length && others.length ? (
          <>
            <select className="input" aria-label="Copy the roles of" value={from} onChange={(e) => setFrom(e.target.value)}>
              <option value="">Or copy the roles of…</option>
              {others.map((e) => (
                <option key={e.id} value={e.id}>
                  {e.title} ({when(e.startsAt)})
                </option>
              ))}
            </select>
            <button type="button" className="btn btn-ghost btn-sm" disabled={busy || !from} onClick={() => save({ copyFrom: from })}>
              Copy
            </button>
          </>
        ) : null}
      </div>
      <Status error={error} />
    </form>
  );
}

function EventRota({ event, others, onChange }) {
  const { data, error, reload } = useLoaded(`/api/admin/rota?event=${encodeURIComponent(event.id)}`);
  const { busy, error: failed, run } = useAction();
  const [editing, setEditing] = useState(false);
  const [pick, setPick] = useState({});
  if (!data) return <Status loading error={error} />;
  const done = async () => {
    setEditing(false);
    await reload();
    await onChange();
  };
  if (editing || !data.roles.length) return <Roles event={event.id} roles={data.roles} others={others} onDone={done} />;
  return (
    <div>
      {data.roles.map((role) => {
        const people = data.people.filter((p) => p.role === role.id);
        const yes = people.filter((p) => p.state === 'yes').length;
        const free = data.viewers.filter((v) => !people.some((p) => p.email === v.email && p.state !== 'no'));
        return (
          <section key={role.id}>
            <h3 className="pt-title">
              {role.name}{' '}
              <span className={yes < role.need ? 'pt-error' : 'pt-muted'}>
                {yes} of {role.need}
              </span>
            </h3>
            <ul className="pt-list">
              {people.map((p) => (
                <li key={p.email} className="pt-row">
                  <span className="pt-grow">{p.name ? `${p.name} (${p.email})` : p.email}</span>
                  <span className="pt-muted">
                    {STATES[p.state]}
                    {p.swap ? ', offering the place' : ''}
                  </span>
                  <button
                    type="button"
                    className="btn btn-ghost btn-sm"
                    disabled={busy}
                    aria-label={`Take ${p.email} off ${role.name}`}
                    onClick={() => run(async () => {
                      await fetchJson(`/api/admin/rota?${new URLSearchParams({ event: event.id, role: role.id, email: p.email })}`, { method: 'DELETE' });
                      await done();
                    })}
                  >
                    Take off
                  </button>
                </li>
              ))}
            </ul>
            {event.over ? null : (
              <form
                className="pt-row"
                onSubmit={(e) => {
                  e.preventDefault();
                  run(async () => {
                    await fetchJson('/api/admin/rota', { method: 'POST', body: { event: event.id, role: role.id, email: pick[role.id] } });
                    setPick({});
                    await done();
                  });
                }}
              >
                <select className="input pt-grow" aria-label={`Ask somebody: ${role.name}`} value={pick[role.id] || ''} onChange={(e) => setPick({ [role.id]: e.target.value })}>
                  <option value="">Ask somebody…</option>
                  {free.map((v) => (
                    <option key={v.email} value={v.email}>
                      {v.name ? `${v.name} (${v.email})` : v.email}
                      {v.lately ? `, serving ${v.lately} times lately` : ''}
                    </option>
                  ))}
                </select>
                <button type="submit" className="btn btn-primary btn-sm" disabled={busy || !pick[role.id]}>
                  Ask
                </button>
              </form>
            )}
          </section>
        );
      })}
      <button type="button" className="btn btn-ghost btn-sm" onClick={() => setEditing(true)}>
        Change the roles
      </button>
      <Status error={failed || error} />
    </div>
  );
}

export function Rota() {
  const { data, error, reload } = useLoaded('/api/admin/rota');
  const [open, setOpen] = useState('');
  if (!data) return <Status loading error={error} />;
  const list = [...data.events.filter((e) => !e.over), ...data.events.filter((e) => e.over).reverse()];
  return (
    <div>
      <p className="pt-muted">
        Ask people to serve at an event. They say yes or no on their Serving page, and are reminded about three days before. Somebody who
        cannot come can offer their place to others who have served in the same role.
      </p>
      {list.length ? null : <p>There are no events yet. Make one under Events.</p>}
      <ul className="pt-list">
        {list.map((e) => (
          <li key={e.id}>
            <div className="pt-row">
              <span className="pt-grow">
                <strong>{e.title}</strong> <span className="pt-muted">{when(e.startsAt)}</span>
              </span>
              <span className={e.short && !e.over ? 'pt-error' : 'pt-muted'}>{e.over ? 'over' : e.roles ? (e.short ? `${e.short} still needed` : 'everyone found') : 'no roles yet'}</span>
              <button type="button" className="btn btn-ghost btn-sm" aria-expanded={open === e.id} onClick={() => setOpen(open === e.id ? '' : e.id)}>
                {open === e.id ? 'Close' : 'Open'}
              </button>
            </div>
            {open === e.id ? <EventRota event={e} others={data.events.filter((o) => o.id !== e.id && o.roles)} onChange={reload} /> : null}
          </li>
        ))}
      </ul>
    </div>
  );
}

export function FollowUps() {
  const { data, error, reload } = useLoaded('/api/admin/followup');
  const { busy, error: failed, run } = useAction();
  const [done, setDone] = useState(false);
  if (!data) return <Status loading error={error} />;
  const send = (url, options) =>
    run(async () => {
      await fetchJson(url, options);
      await reload();
      return true;
    });
  const people = data.people.filter((p) => p.done === done);
  return (
    <div>
      <p className="pt-muted">
        People who have not visited for a month, people who are new, and people who had a place at an event and were not checked in. A group’s
        leaders see the same for their own group, by name. While this is on, everyone’s activity page says so.
      </p>
      <label className="pt-check">
        <input
          type="checkbox"
          checked={data.on}
          disabled={busy || !data.canChange}
          onChange={(e) => send('/api/admin/followup', { method: 'POST', body: { on: e.target.checked } })}
        />
        <span>
          Keep a follow-up list
          {data.canChange ? null : <span className="pt-muted">Only an owner can change this.</span>}
        </span>
      </label>
      <Status error={failed || error} />
      {data.on ? (
        <>
          <div className="pt-tabs" role="group" aria-label="Which people">
            {[
              [false, 'To follow up'],
              [true, 'Already in touch'],
            ].map(([value, label]) => (
              <button key={label} type="button" className="btn btn-ghost btn-sm" aria-pressed={done === value} onClick={() => setDone(value)}>
                {label} ({data.people.filter((p) => p.done === value).length})
              </button>
            ))}
          </div>
          {people.length ? null : <p>Nobody just now.</p>}
          <ul className="pt-list">
            {people.slice(0, 200).map((p) => (
              <Person
                key={p.email}
                name={p.name ? `${p.name} (${p.email})` : p.email}
                row={p}
                send={(body) => send('/api/admin/followup', { method: 'POST', body: { email: p.email, ...body } })}
                onDelete={(note) => send(`/api/admin/followup?note=${encodeURIComponent(note)}`, { method: 'DELETE' })}
              />
            ))}
          </ul>
          {people.length > 200 ? <p className="pt-muted">{people.length - 200} more are not shown.</p> : null}
        </>
      ) : null}
    </div>
  );
}

export function PrayerWall() {
  const { data, error, reload } = useLoaded('/api/admin/prayer');
  const { busy, error: failed, run } = useAction();
  if (!data) return <Status loading error={error} />;
  return (
    <div>
      <p className="pt-muted">
        People ask for prayer, for their group or for everyone who can sign in, and others say they have prayed. Anyone who can moderate comments
        for the whole portal sees every request on that page, and can delete any. A name somebody left out is not shown to moderators either, but
        it is in the record, and so in an owner’s backup.
      </p>
      <label className="pt-check">
        <input
          type="checkbox"
          checked={data.on}
          disabled={busy}
          onChange={(e) =>
            run(async () => {
              await fetchJson('/api/admin/prayer', { method: 'POST', body: { on: e.target.checked } });
              await reload();
            })
          }
        />
        <span>Open the prayer wall</span>
      </label>
      <p>
        {data.count} requests{data.reported ? `, ${data.reported} reported` : ''}.{' '}
        {data.on ? (
          <Link href="/prayer" className="pt-link">
            See them
          </Link>
        ) : null}
      </p>
      <Status error={failed || error} />
    </div>
  );
}

export function Outlines({ videos }) {
  const have = useLoaded('/api/admin/outlines');
  const [video, setVideo] = useState('');
  const done = new Set(have.data?.videos || []);
  return (
    <div>
      <p className="pt-muted">
        An outline beside the player, with gaps people fill in while they watch and can print or save. Put the words they fill in inside double
        square brackets, and start a heading with #. What each person writes is private to them.
      </p>
      <Field label="Video">
        <select className="input" value={video} onChange={(e) => setVideo(e.target.value)}>
          <option value="">Choose a video…</option>
          {videos.map((v) => (
            <option key={v.guid} value={v.guid}>
              {done.has(v.guid) ? '✓ ' : ''}
              {v.title}
            </option>
          ))}
        </select>
      </Field>
      {video ? <OutlineForm key={video} video={video} onSaved={have.reload} /> : null}
    </div>
  );
}

function OutlineForm({ video, onSaved }) {
  const { data, error } = useLoaded(`/api/admin/outlines?video=${encodeURIComponent(video)}`);
  const { busy, error: failed, run } = useAction();
  const [text, setText] = useState(null);
  const [message, setMessage] = useState('');
  if (!data) return <Status loading error={error} />;
  const save = (event) => {
    event.preventDefault();
    setMessage('');
    run(async () => {
      const { blanks } = await fetchJson('/api/admin/outlines', { method: 'POST', body: { video, text: text ?? data.text } });
      setMessage(`Saved, with ${blanks} gaps.`);
      await onSaved();
    });
  };
  return (
    <form onSubmit={save}>
      <Field label="Outline">
        <textarea
          className="input pt-textarea"
          rows={12}
          maxLength={20000}
          placeholder={'# Found again\nThe shepherd left the [[ninety-nine]].\nWhen he found it he was full of [[joy]].'}
          value={text ?? data.text}
          onChange={(e) => setText(e.target.value)}
        />
      </Field>
      <button type="submit" className="btn btn-primary btn-sm" disabled={busy}>
        {busy ? 'Saving…' : 'Save'}
      </button>
      <span className="pt-muted" role="status">
        {' '}
        {message}
      </span>
      <Status error={failed} />
    </form>
  );
}
