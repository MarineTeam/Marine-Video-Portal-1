import { useState } from 'react';
import { fetchJson } from '../../../lib/features/fetchJson';
import { Field, GroupPick, Status, useAction, useLoaded } from './shared';

function Choose({ video, groups, onDone, label }) {
  const { busy, error, run } = useAction();
  const [who, setWho] = useState('all');
  const [chosen, setChosen] = useState([]);
  const [tell, setTell] = useState(false);
  const post = (body) =>
    run(async () => {
      await fetchJson('/api/admin/publishing', { method: 'POST', body: { video: video.guid, ...body } });
      await onDone();
    });
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        post({ groups: who === 'all' ? [] : chosen, tell });
      }}
    >
      <Field label="Who can see it">
        <select className="input" value={who} onChange={(e) => setWho(e.target.value)}>
          <option value="all">Everyone who can see the library</option>
          <option value="groups">Only some groups</option>
        </select>
      </Field>
      {who === 'groups' ? <GroupPick groups={groups} value={chosen} onChange={setChosen} label="Groups" /> : null}
      <label className="pt-check">
        <input type="checkbox" checked={tell} onChange={(e) => setTell(e.target.checked)} />
        <span>Send them a notification</span>
      </label>
      <div className="pt-row">
        <button type="submit" className="btn btn-primary btn-sm" disabled={busy || (who === 'groups' && !chosen.length)}>
          {busy ? 'Working…' : label}
        </button>
        {label === 'Publish' ? null : (
          <button type="button" className="btn btn-ghost btn-sm" disabled={busy} onClick={() => post({ hide: true })}>
            Hide it
          </button>
        )}
      </div>
      <Status error={error} />
    </form>
  );
}

// Publishing: what is waiting, and who sees what.
export default function Publish() {
  const { data, error, reload } = useLoaded('/api/admin/publishing');
  const setting = useAction();
  const [other, setOther] = useState('');
  if (!data) return <Status loading error={error} />;
  const change = data.others.find((v) => v.guid === other);
  return (
    <div className="pt-stack">
      <div>
        <label className="pt-check">
          <input
            type="checkbox"
            checked={data.on}
            disabled={setting.busy}
            onChange={(e) =>
              setting.run(async () => {
                await fetchJson('/api/admin/publishing', { method: 'POST', body: { on: e.target.checked } });
                await reload();
              })
            }
          />
          <span>New videos start hidden until someone publishes them</span>
        </label>
        <p className="pt-muted">
          This covers every way a video can arrive: uploads here or in bunny’s dashboard, event recordings, and copies from
          another portal. Videos already in the library stay as they are. Staff see hidden videos, and a private link you send
          to one person still works.
        </p>
        <Status error={setting.error || error} />
      </div>
      <section>
        <h3>Waiting to be published ({data.waiting.length})</h3>
        {data.waiting.length ? (
          <ul className="pt-list">
            {data.waiting.map((v) => (
              <li key={v.guid}>
                <details>
                  <summary>{v.title}</summary>
                  <Choose video={v} groups={data.groups} onDone={reload} label="Publish" />
                </details>
              </li>
            ))}
          </ul>
        ) : (
          <p className="pt-muted">Nothing is waiting.</p>
        )}
      </section>
      {data.limited.length ? (
        <section>
          <h3>For some groups only</h3>
          <ul className="pt-list">
            {data.limited.map((v) => (
              <li key={v.guid}>
                <details>
                  <summary>
                    {v.title} <span className="pt-muted">{v.groups.join(', ')}</span>
                  </summary>
                  <Choose video={v} groups={data.groups} onDone={reload} label="Change" />
                </details>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
      <section>
        <h3>Change another video</h3>
        <Field label="Video">
          <select className="input" value={other} onChange={(e) => setOther(e.target.value)}>
            <option value="">Choose a video…</option>
            {data.others.map((v) => (
              <option key={v.guid} value={v.guid}>
                {v.title}
              </option>
            ))}
          </select>
        </Field>
        {change ? <Choose key={other} video={change} groups={data.groups} onDone={() => reload().then(() => setOther(''))} label="Change" /> : null}
      </section>
    </div>
  );
}
