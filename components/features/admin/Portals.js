// The Tools tab's view across the owner's portals: copy videos between them,
// and see and change who may use each.
import { useState } from 'react';
import { fetchJson } from '../../../lib/features/fetchJson';
import { when } from '../when';
import { Field, Status, useAction, useLoaded } from './shared';

const VIEWS = { videos: ['Videos', Videos], people: ['People', People], activity: ['Activity', Activity] };

export default function Portals() {
  const { data, error } = useLoaded('/api/admin/portals');
  const [view, setView] = useState('videos');
  if (!data) return <Status loading error={error} />;
  const View = VIEWS[view][1];
  return (
    <>
      <p className="pt-muted">Each portal keeps its own viewers, sign-in and look. This works in the ones where you are an owner.</p>
      <ul className="pt-list">
        {data.portals.map((p) => (
          <li key={p.id}>
            <strong>{p.name}</strong>{' '}
            <span className={p.ok ? 'pt-muted' : 'pt-error'}>
              {p.ok ? (p.same && p.id !== 'here' ? 'connected; shares this portal’s bunny.net library, so it already has the same videos' : 'connected') : p.error}
            </span>
          </li>
        ))}
      </ul>
      <div className="pt-tabs" role="group" aria-label="Show">
        {Object.entries(VIEWS).map(([name, [label]]) => (
          <button key={name} type="button" className="btn btn-ghost btn-sm" aria-pressed={name === view} onClick={() => setView(name)}>
            {label}
          </button>
        ))}
      </div>
      <View key={view} marks={data.portals} />
    </>
  );
}

function usePortals(show) {
  const loaded = useLoaded(`/api/admin/portals?show=${show}`);
  return { ...loaded, portals: loaded.data?.portals };
}

function Choose({ portals, value, onChange, label }) {
  return (
    <div className="pt-field" role="group" aria-label={label}>
      <span>{label}</span>
      <div className="pt-row">
        {portals.map((p) => (
          <label key={p.id} className="pt-row">
            <input type="checkbox" checked={value.includes(p.id)} onChange={(e) => onChange(e.target.checked ? [...value, p.id] : value.filter((id) => id !== p.id))} />
            {p.name}
          </label>
        ))}
      </div>
    </div>
  );
}

function Results({ results }) {
  return (
    <ul className="pt-list" role="status">
      {(results || []).map((r, i) => (
        <li key={i} className={r.ok ? '' : 'pt-error'}>
          {r.portal}: {r.what}
          {r.ok ? ' ✓' : `. ${r.error}`}
        </li>
      ))}
    </ul>
  );
}

const post = (body) => fetchJson('/api/admin/portals', { method: 'POST', body });

function Videos({ marks }) {
  const { portals, error } = usePortals('videos');
  const { busy, error: failed, run } = useAction();
  const [from, setFrom] = useState('here');
  const [filter, setFilter] = useState('');
  const [chosen, setChosen] = useState([]);
  const [to, setTo] = useState([]);
  const [results, setResults] = useState(null);
  if (!portals) return <Status loading error={error} />;
  const source = portals.find((p) => p.id === from);
  const mark = (id) => marks.find((m) => m.id === id)?.mark;
  const others = portals.filter((p) => p.id !== from && p.ok && mark(p.id) !== mark(from));
  // By title: a copy has its own id.
  const elsewhere = (title) => portals.filter((p) => p.id !== from && p.videos?.some((v) => v.title === title)).map((p) => p.name);
  const shown = (source?.videos || []).filter((v) => v.title.toLowerCase().includes(filter.trim().toLowerCase())).slice(0, 100);
  const copy = () =>
    run(async () => {
      setResults((await post({ copy: chosen, from, to })).results);
      setChosen([]);
    });
  return (
    <>
      <p className="pt-muted">
        Upload a video to one portal, then copy it to the others with its chapters, summary, speakers and topics. Each copy is
        a separate video after that. It is there for everyone in that portal as soon as it arrives, as with an upload.
        Recordings there shows how it is getting on.
      </p>
      <Field label="Copy from">
        <select
          className="input"
          value={from}
          onChange={(e) => {
            setFrom(e.target.value);
            setChosen([]);
            setTo([]);
          }}
        >
          {portals.map((p) => (
            <option key={p.id} value={p.id} disabled={!p.ok}>
              {p.name}
            </option>
          ))}
        </select>
      </Field>
      <Field label="Show videos containing">
        <input className="input" value={filter} onChange={(e) => setFilter(e.target.value)} />
      </Field>
      <div className="pt-pick" role="group" aria-label="Videos">
        {shown.map((v) => (
          <label key={v.guid}>
            <input
              type="checkbox"
              checked={chosen.includes(v.guid)}
              disabled={!chosen.includes(v.guid) && chosen.length >= 10}
              onChange={(e) => setChosen(e.target.checked ? [...chosen, v.guid] : chosen.filter((id) => id !== v.guid))}
            />
            <span>
              {v.title} <span className="pt-muted">{elsewhere(v.title).length ? `also in ${elsewhere(v.title).join(', ')}` : ''}</span>
            </span>
          </label>
        ))}
      </div>
      <Choose portals={others} value={to} onChange={setTo} label="Copy to" />
      <button type="button" className="btn btn-primary btn-sm" disabled={busy || !chosen.length || !to.length} onClick={copy}>
        {busy ? 'Copying…' : `Copy ${chosen.length}`}
      </button>
      <Results results={results} />
      <Status error={failed || error} />
    </>
  );
}

function People() {
  const { portals, error, reload } = usePortals('people');
  const { busy, error: failed, run } = useAction();
  const [emails, setEmails] = useState('');
  const [to, setTo] = useState([]);
  const [filter, setFilter] = useState('');
  const [results, setResults] = useState(null);
  if (!portals) return <Status loading error={error} />;
  const working = portals.filter((p) => p.ok);
  const people = new Map();
  for (const p of working) {
    for (const person of p.people) people.set(person.email, { ...people.get(person.email), [p.id]: person });
  }
  const shown = [...people.keys()].filter((email) => email.includes(filter.trim().toLowerCase())).sort();
  const change = (body) =>
    run(async () => {
      setResults((await post(body)).results);
      await reload();
      return true;
    });
  const add = (event) => {
    event.preventDefault();
    change({ add: emails.split(/[\s,;]+/).filter(Boolean), to }).then((ok) => ok && setEmails(''));
  };
  const remove = (email, portal) => {
    if (window.confirm(`Remove ${email} from ${portal.name}? What it holds about them, such as notes and watch history, is deleted.`)) {
      change({ remove: email, to: [portal.id] });
    }
  };
  return (
    <>
      <form className="pt-form" onSubmit={add}>
        <Field label="Add viewers (email addresses)">
          <textarea className="input" rows={2} required value={emails} onChange={(e) => setEmails(e.target.value)} />
        </Field>
        <Choose portals={working} value={to} onChange={setTo} label="to" />
        <div>
          <button type="submit" className="btn btn-primary btn-sm" disabled={busy || !to.length}>
            Add
          </button>
        </div>
      </form>
      <Results results={results} />
      <Status error={failed || error} />
      <Field label="Show addresses containing">
        <input className="input" value={filter} onChange={(e) => setFilter(e.target.value)} />
      </Field>
      <div className="pt-scroll">
        <table className="pt-table">
          <thead>
            <tr>
              <th>Person</th>
              {working.map((p) => (
                <th key={p.id}>{p.name}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {shown.slice(0, 200).map((email) => (
              <tr key={email}>
                <td>{email}</td>
                {working.map((p) => {
                  const there = people.get(email)[p.id];
                  return (
                    <td key={p.id}>
                      {there ? (
                        <>
                          {there.lastSeen ? when(there.lastSeen) : 'added, not seen yet'}{' '}
                          <button type="button" className="btn btn-ghost btn-sm" disabled={busy} onClick={() => remove(email, p)} aria-label={`Remove ${email} from ${p.name}`}>
                            Remove
                          </button>
                        </>
                      ) : (
                        ''
                      )}
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {shown.length > 200 ? <p className="pt-muted">The first 200 of {shown.length}.</p> : null}
    </>
  );
}

function Activity() {
  const { portals, error } = usePortals('activity');
  if (!portals) return <Status loading error={error} />;
  const entries = portals
    .filter((p) => p.ok)
    .flatMap((p) => p.entries.map((e) => ({ ...e, portal: p.name })))
    .sort((a, b) => Date.parse(b.at || 0) - Date.parse(a.at || 0));
  return (
    <div className="pt-scroll">
      <table className="pt-table">
        <thead>
          <tr>
            <th>When</th>
            <th>Portal</th>
            <th>Who</th>
            <th>What</th>
          </tr>
        </thead>
        <tbody>
          {entries.map((e, i) => (
            <tr key={i}>
              <td>{when(e.at)}</td>
              <td>{e.portal}</td>
              <td>{e.actor}</td>
              <td>{[e.action, typeof e.detail === 'string' ? e.detail : ''].filter(Boolean).join(': ')}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
