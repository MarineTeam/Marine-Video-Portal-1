import { useEffect, useState } from 'react';
import Link from 'next/link';
import PortalShell from '../../components/PortalShell';
import { currentLanguage } from '../../components/features/Translate';
import { fetchJson } from '../../lib/features/fetchJson';
import { withMonitorPage } from '../../lib/monitor';
import { pageViewer } from '../../lib/portal';
import { watchHref } from '../../lib/watchPath';

async function gssp(context) {
  const page = await pageViewer(context);
  return page.props ? { props: { ...page.props, id: String(context.params.id) } } : page;
}

export const getServerSideProps = withMonitorPage(gssp);

// A translation to open the passage in, for each language the portal speaks.
// English is left to the reader's own choice on that site.
const VERSIONS = { es: 'RVR1960', fr: 'LSG', pt: 'ARC', zh: 'CUVMPS' };
function passageHref(passage) {
  const version = VERSIONS[currentLanguage()];
  return `https://www.biblegateway.com/passage/?${new URLSearchParams({ search: passage, ...(version ? { version } : {}) })}`;
}

// Recordings on one day's passages, asked for when wanted.
function Recordings({ plan, day }) {
  const [videos, setVideos] = useState(null);
  const [error, setError] = useState('');
  const load = () =>
    fetchJson(`/api/plans?${new URLSearchParams({ id: plan, day })}`)
      .then((data) => setVideos(data.videos))
      .catch((err) => setError(err.message));
  if (error) return <p className="pt-error">{error}</p>;
  if (!videos) {
    return (
      <p className="pt-gap">
        <button type="button" className="btn btn-ghost btn-sm" onClick={load}>
          Recordings on this
        </button>
      </p>
    );
  }
  if (!videos.length) return <p className="pt-muted">None yet.</p>;
  return (
    <ul className="pt-list">
      {videos.map((v) => (
        <li key={v.guid}>
          <Link href={watchHref(v.guid)} className="pt-link" translate="no">
            {v.title}
          </Link>
        </li>
      ))}
    </ul>
  );
}

export default function Plan({ id, ...shell }) {
  const [plan, setPlan] = useState(null);
  const [error, setError] = useState('');
  const load = () =>
    fetchJson(`/api/plans?id=${encodeURIComponent(id)}`)
      .then((data) => setPlan(data.plan))
      .catch((err) => setError(err.message === 'Not found' ? 'There is no reading plan here.' : err.message));
  useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once for each plan
  }, [id]);
  const send = async (body) => {
    setError('');
    try {
      await fetchJson('/api/plans', { method: 'POST', body: { id, ...body } });
      await load();
    } catch (err) {
      setError(err.message);
    }
  };
  const today = plan?.next ?? null;
  return (
    <PortalShell {...shell} title={plan?.title || 'Reading plan'}>
      <p>
        <Link href="/plans" className="pt-link">
          Reading plans
        </Link>
      </p>
      {error ? <p className="pt-error">{error}</p> : null}
      {!plan && !error ? <p className="pt-muted">Loading…</p> : null}
      {plan ? (
        <div className="pt-stack">
          {plan.description ? <p className="pt-text">{plan.description}</p> : null}
          {!plan.joined ? (
            <div>
              <button type="button" className="btn btn-primary btn-sm" onClick={() => send({ join: true })}>
                Start this plan
              </button>
            </div>
          ) : today === null ? (
            <p>✓ You have read all of it.</p>
          ) : (
            <section className="card pt-card">
              <h2 className="pt-title">{`Day ${today + 1}`}</h2>
              <p>
                <a href={passageHref(plan.days[today])} target="_blank" rel="noopener noreferrer" className="pt-link" translate="no">
                  {plan.days[today]}
                </a>
              </p>
              {plan.behind > 1 ? <p className="pt-muted">{plan.behind} days behind. There is no hurry: carry on from here.</p> : null}
              <div className="pt-row">
                <button type="button" className="btn btn-primary btn-sm" onClick={() => send({ day: today, done: true })}>
                  I have read this
                </button>
              </div>
              <Recordings key={today} plan={id} day={today} />
            </section>
          )}
          <section>
            {plan.days.map((passage, i) => (
              <label key={i} className="pt-day">
                <input
                  type="checkbox"
                  disabled={!plan.joined}
                  checked={plan.done.includes(i)}
                  aria-label={`Day ${i + 1} is read`}
                  onChange={(e) => send({ day: i, done: e.target.checked })}
                />
                <span className="pt-muted">{`Day ${i + 1}`}</span>
                <a href={passageHref(passage)} target="_blank" rel="noopener noreferrer" className="pt-link pt-grow" translate="no">
                  {passage}
                </a>
              </label>
            ))}
          </section>
          {plan.joined ? (
            <div>
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                onClick={() => {
                  if (window.confirm('Stop this plan? The days you have ticked are forgotten.')) send({ join: false });
                }}
              >
                Stop this plan
              </button>
            </div>
          ) : null}
        </div>
      ) : null}
    </PortalShell>
  );
}
