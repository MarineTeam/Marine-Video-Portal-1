import { useEffect, useState } from 'react';
import Link from 'next/link';
import PortalShell from '../../components/PortalShell';
import VideoGrid from '../../components/features/VideoGrid';
import { fetchJson } from '../../lib/features/fetchJson';
import { withMonitorPage } from '../../lib/monitor';
import { pageViewer } from '../../lib/portal';

async function gssp(context) {
  const page = await pageViewer(context);
  return page.props ? { props: { ...page.props, name: String(context.params.name) } } : page;
}

export const getServerSideProps = withMonitorPage(gssp);

export default function Speaker({ name, ...shell }) {
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  useEffect(() => {
    fetchJson(`/api/browse?speaker=${encodeURIComponent(name)}`)
      .then(setData)
      .catch((err) => setError(err.message === 'Not found' ? 'There is nothing here from this speaker.' : err.message));
  }, [name]);
  return (
    <PortalShell {...shell} title={data?.speaker.name || 'Speaker'}>
      <p>
        <Link href="/browse" className="pt-link">
          All speakers and topics
        </Link>
      </p>
      {error ? <p className="pt-error">{error}</p> : null}
      {!data && !error ? <p className="pt-muted">Loading…</p> : null}
      {data?.speaker.bio ? <p className="pt-text">{data.speaker.bio}</p> : null}
      {data ? <VideoGrid videos={data.videos} /> : null}
    </PortalShell>
  );
}
