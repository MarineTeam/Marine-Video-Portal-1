// Who signed up for an event, who came, and the poster that checks people in.
import { useState } from 'react';
import { fetchJson } from '../../../lib/features/fetchJson';
import { qrGrid, qrPath } from '../../../lib/features/qr';
import { when } from '../when';
import { Status, useAction, useLoaded } from './shared';

export default function EventPeople({ event }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" className="btn btn-ghost btn-sm" aria-expanded={open} onClick={() => setOpen(!open)}>
        {open ? 'Hide sign-ups' : 'Sign-ups and check-in'}
      </button>
      {open ? <People event={event} /> : null}
    </>
  );
}

function People({ event }) {
  const { data, error, reload } = useLoaded(`/api/admin/signups?id=${encodeURIComponent(event.id)}`);
  const { busy, error: failed, run } = useAction();
  const [email, setEmail] = useState('');
  const [poster, setPoster] = useState(false);
  if (!data) return <Status loading error={error} />;
  const send = (body) =>
    run(async () => {
      await fetchJson('/api/admin/signups', { method: 'POST', body: { id: event.id, ...body } });
      await reload();
      return true;
    });
  const add = (e) => {
    e.preventDefault();
    send({ email, came: true }).then((ok) => ok && setEmail(''));
  };
  const count = (state) => data.people.filter((p) => p.state === state).length;
  return (
    <div>
      <p role="status">
        {count('going')} going{data.places ? ` of ${data.places} places, ${count('waiting')} waiting` : ''}. {data.people.filter((p) => p.came).length} came.
      </p>
      <div className="pt-row">
        <button type="button" className="btn btn-ghost btn-sm" onClick={reload}>
          Refresh
        </button>
        {data.poster ? (
          <button type="button" className="btn btn-ghost btn-sm" aria-expanded={poster} onClick={() => setPoster(!poster)}>
            {poster ? 'Hide the poster' : 'Poster for the door'}
          </button>
        ) : (
          <span className="pt-muted">For a poster with a code, set the portal&apos;s address (see the README).</span>
        )}
      </div>
      {poster && data.poster ? <Poster event={event} url={data.poster} /> : null}
      <form className="pt-row pt-gap" onSubmit={add}>
        <input className="input pt-grow" type="email" required aria-label="Email address" placeholder="Check someone in by email address" value={email} onChange={(e) => setEmail(e.target.value)} />
        <button type="submit" className="btn btn-ghost btn-sm" disabled={busy}>
          Check in
        </button>
      </form>
      <Status error={failed || error} />
      <div className="pt-scroll">
        <table className="pt-table">
          <thead>
            <tr>
              <th>Person</th>
              <th>Signed up</th>
              <th>Came</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {data.people.map((p) => (
              <tr key={p.email}>
                <td>{p.name ? `${p.name} (${p.email})` : p.email}</td>
                <td>{p.state}</td>
                <td>
                  <label>
                    <input type="checkbox" checked={Boolean(p.came)} disabled={busy} onChange={(e) => send({ email: p.email, came: e.target.checked })} aria-label={`${p.email} came`} />{' '}
                    {p.came ? when(p.came) : ''}
                  </label>
                </td>
                <td>
                  {p.state === 'going' || p.state === 'waiting' ? (
                    <button type="button" className="btn btn-ghost btn-sm" disabled={busy} onClick={() => send({ remove: p.email })} aria-label={`Take ${p.email} off the list`}>
                      Take off
                    </button>
                  ) : null}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

// Dark on white whatever the theme: a camera has to read it.
function Poster({ event, url }) {
  const grid = qrGrid(url);
  if (!grid) return <p className="pt-error">The portal&apos;s address is too long for a code.</p>;
  const size = grid.length + 8;
  return (
    <>
      <section className="pt-certificate pt-poster pt-gap">
        <p className="pt-certificate-name">{event.title}</p>
        <p>{when(event.startsAt)}</p>
        <svg viewBox={`-4 -4 ${size} ${size}`} role="img" aria-label="Code to check in" shapeRendering="crispEdges">
          <path d={qrPath(grid)} fill="#000" />
        </svg>
        <p className="pt-certificate-course">Point your phone&apos;s camera here to check in</p>
      </section>
      <button type="button" className="btn btn-ghost btn-sm" onClick={() => window.print()}>
        Print the poster
      </button>
    </>
  );
}
