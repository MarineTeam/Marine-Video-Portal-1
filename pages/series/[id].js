import { useEffect, useState } from 'react';
import Link from 'next/link';
import PortalShell from '../../components/PortalShell';
import Course from '../../components/features/Course';
import HandoutList from '../../components/features/HandoutList';
import { fetchJson } from '../../lib/features/fetchJson';
import { clock } from '../../lib/features/util';
import { withMonitorPage } from '../../lib/monitor';
import { pageViewer } from '../../lib/portal';
import { watchHref } from '../../lib/watchPath';

async function gssp(context) {
  const page = await pageViewer(context);
  return page.props ? { props: { ...page.props, id: String(context.params.id) } } : page;
}

export const getServerSideProps = withMonitorPage(gssp);

export default function SeriesPage({ id, ...shell }) {
  const [series, setSeries] = useState(null);
  const [handouts, setHandouts] = useState([]);
  const [error, setError] = useState('');
  useEffect(() => {
    fetchJson(`/api/series?id=${encodeURIComponent(id)}`)
      .then((data) => setSeries(data.series))
      .catch((err) => setError(err.message === 'Not found' ? 'There is no series here.' : err.message));
    fetchJson(`/api/handouts?series=${encodeURIComponent(id)}`)
      .then((data) => setHandouts(data.handouts))
      .catch(() => {});
  }, [id]);
  return (
    <PortalShell {...shell} title={series?.title || 'Series'}>
      <p>
        <Link href="/series" className="pt-link">
          All series
        </Link>
      </p>
      {error ? <p className="pt-error">{error}</p> : null}
      {!series && !error ? <p className="pt-muted">Loading…</p> : null}
      {series ? (
        <>
          {series.description ? <p className="pt-text">{series.description}</p> : null}
          <div className="pt-row pt-gap">
            <span className="pt-grow pt-muted">
              {series.finishedCount} of {series.videos.length} watched
            </span>
            {series.nextUp ? (
              <Link href={watchHref(series.nextUp)} className="btn btn-primary btn-sm">
                {series.finishedCount ? 'Continue' : 'Start'}
              </Link>
            ) : null}
          </div>
          <ol className="pt-list">
            {series.videos.map((video) => (
              <li key={video.guid} className="card pt-card pt-row">
                <span className="pt-muted">{video.number}</span>
                <Link href={watchHref(video.guid)} className="pt-link pt-grow">
                  {video.title}
                </Link>
                <span className="pt-muted">
                  {video.finished ? '✓ Watched' : video.length ? clock(video.length) : ''}
                </span>
              </li>
            ))}
          </ol>
          <div className="pt-stack">
            <Course series={series} />
            <HandoutList handouts={handouts} />
          </div>
        </>
      ) : null}
    </PortalShell>
  );
}
