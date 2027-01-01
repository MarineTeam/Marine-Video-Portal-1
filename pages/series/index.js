import { useEffect, useState } from 'react';
import PortalShell from '../../components/PortalShell';
import { SeriesCard } from '../../components/features/HomeExtras';
import { fetchJson } from '../../lib/features/fetchJson';
import { withMonitorPage } from '../../lib/monitor';
import { pageViewer } from '../../lib/portal';

export const getServerSideProps = withMonitorPage(pageViewer);

export default function SeriesList(shell) {
  const [series, setSeries] = useState(null);
  const [error, setError] = useState('');
  useEffect(() => {
    fetchJson('/api/series')
      .then((data) => setSeries(data.series))
      .catch((err) => setError(err.message));
  }, []);
  return (
    <PortalShell {...shell} title="Series">
      {error ? <p className="pt-error">{error}</p> : null}
      {series === null && !error ? <p className="pt-muted">Loading…</p> : null}
      {series?.length === 0 ? <p className="pt-muted">There are no series yet.</p> : null}
      <div className="pt-grid">{(series || []).map((s) => <SeriesCard key={s.id} series={s} />)}</div>
    </PortalShell>
  );
}
