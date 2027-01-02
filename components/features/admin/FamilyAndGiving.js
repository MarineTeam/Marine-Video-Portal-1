import { useState } from 'react';
import { fetchJson } from '../../../lib/features/fetchJson';
import { Field, Status, useAction, useLoaded } from './shared';

export function Children({ videos }) {
  const { data, error, reload } = useLoaded('/api/admin/kids');
  const { busy, error: failed, run } = useAction();
  const [filter, setFilter] = useState('');
  if (!data) return <Status loading error={error} />;
  const post = (body) =>
    run(async () => {
      await fetchJson('/api/admin/kids', { method: 'POST', body });
      await reload();
    });
  const marked = new Set(data.videos);
  const found = videos.filter((v) => v.title.toLowerCase().includes(filter.trim().toLowerCase()));
  return (
    <div>
      <p className="pt-muted">
        A parent adds their children under Family, and hands over the device: the child then sees only the videos marked here that the parent may
        watch, until the parent types their number. Watch a video through before you mark it.
      </p>
      <label className="pt-check">
        <input type="checkbox" checked={data.on} disabled={busy || !data.canChange} onChange={(e) => post({ on: e.target.checked })} />
        <span>
          Let parents add children
          {data.canChange ? null : <span className="pt-muted">Only an owner can change this.</span>}
        </span>
      </label>
      <p>{videos.filter((v) => marked.has(v.guid)).length} videos are marked as suitable for children.</p>
      <input className="input" type="search" aria-label="Find a video" placeholder="Find a video" value={filter} onChange={(e) => setFilter(e.target.value)} />
      <ul className="pt-list">
        {found.slice(0, 100).map((v) => (
          <li key={v.guid}>
            <label className="pt-check">
              <input type="checkbox" checked={marked.has(v.guid)} disabled={busy} onChange={(e) => post({ videoIds: [v.guid], suitable: e.target.checked })} />
              <span>{v.title}</span>
            </label>
          </li>
        ))}
      </ul>
      {found.length > 100 ? <p className="pt-muted">{found.length - 100} more: type part of a title.</p> : null}
      <Status error={failed || error} />
    </div>
  );
}

const lines = (text) => text.split('\n').map((l) => l.trim()).filter(Boolean);

export function GivingSetup() {
  const { data, error, reload } = useLoaded('/api/admin/giving');
  if (!data) return <Status loading error={error} />;
  return <GivingForm data={data} reload={reload} />;
}

function GivingForm({ data, reload }) {
  const { busy, error, run } = useAction();
  const [message, setMessage] = useState('');
  const [form, setForm] = useState(() => ({
    ...data.settings,
    amounts: data.settings.amounts.join(', '),
    funds: data.settings.funds.join('\n'),
    timeZone: data.settings.name ? data.settings.timeZone : Intl.DateTimeFormat().resolvedOptions().timeZone,
  }));
  const change = (patch) => {
    setMessage('');
    setForm({ ...form, ...patch });
  };
  const save = (event) => {
    event.preventDefault();
    run(async () => {
      const settings = { ...form, amounts: form.amounts.split(/[\s,]+/).filter(Boolean).map(Number), funds: lines(form.funds) };
      await fetchJson('/api/admin/giving', { method: 'POST', body: { settings } });
      await reload();
      setMessage('Saved.');
    });
  };
  return (
    <form className="pt-form" onSubmit={save}>
      <p className="pt-muted">
        Gifts are paid on Stripe’s page and go to your Stripe account. Who gave what is shown to nobody here but the giver: look in Stripe. Removing
        a viewer does NOT stop their monthly gift, and they can then no longer stop it here. Stop it in Stripe first.
      </p>
      {data.ready ? null : <p className="pt-error">Stripe is not set up. The README says how.</p>}
      {data.test ? <p className="pt-error">This is using Stripe’s test key: no real money moves.</p> : null}
      <label className="pt-check">
        <input type="checkbox" checked={form.on} onChange={(e) => change({ on: e.target.checked })} />
        <span>Open giving to everyone who can sign in</span>
      </label>
      <Field label="Who the money goes to">
        <input className="input" maxLength={120} value={form.name} onChange={(e) => change({ name: e.target.value })} />
      </Field>
      <Field label="Currency">
        <select className="input" value={form.currency} onChange={(e) => change({ currency: e.target.value })}>
          {data.currencies.map((c) => (
            <option key={c} value={c}>
              {c.toUpperCase()}
            </option>
          ))}
        </select>
      </Field>
      <Field label="Amounts to offer, whole numbers, up to six">
        <input className="input" placeholder="10, 25, 50, 100" value={form.amounts} onChange={(e) => change({ amounts: e.target.value })} />
      </Field>
      <Field label="What people can give to, one on each line (may be empty)">
        <textarea className="input pt-textarea" rows={3} value={form.funds} onChange={(e) => change({ funds: e.target.value })} />
      </Field>
      <Field label="Your address, for yearly statements">
        <textarea className="input pt-textarea" rows={3} maxLength={300} value={form.address} onChange={(e) => change({ address: e.target.value })} />
      </Field>
      <Field label="What your tax office asks a statement to say, such as your charity number">
        <textarea className="input pt-textarea" rows={2} maxLength={500} value={form.line} onChange={(e) => change({ line: e.target.value })} />
      </Field>
      <Field label="Time zone, which decides the year of a gift on New Year’s Eve">
        <input className="input" value={form.timeZone} onChange={(e) => change({ timeZone: e.target.value })} />
      </Field>
      <div>
        <button type="submit" className="btn btn-primary btn-sm" disabled={busy}>
          Save
        </button>{' '}
        <span role="status">{message}</span>
      </div>
      <Status error={error} />
    </form>
  );
}
