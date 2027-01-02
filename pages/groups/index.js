import { useEffect, useState } from 'react';
import Link from 'next/link';
import PortalShell from '../../components/PortalShell';
import { fetchJson } from '../../lib/features/fetchJson';
import { withMonitorPage } from '../../lib/monitor';
import { pageViewer } from '../../lib/portal';

export const getServerSideProps = withMonitorPage(pageViewer);

export default function Groups(shell) {
  const [groups, setGroups] = useState(null);
  const [error, setError] = useState('');
  useEffect(() => {
    fetchJson('/api/groups')
      .then((data) => setGroups(data.groups))
      .catch((err) => setError(err.message));
  }, []);
  return (
    <PortalShell {...shell} title="My groups">
      {error ? <p className="pt-error">{error}</p> : null}
      {groups === null && !error ? <p className="pt-muted">Loading…</p> : null}
      {groups?.length === 0 ? <p>None of your groups has a page yet.</p> : null}
      <ul className="pt-list">
        {(groups || []).map((g) => (
          <li key={g.id} className="card pt-card pt-row">
            <Link href={`/groups/${encodeURIComponent(g.id)}`} className="pt-link pt-grow" translate="no">
              {g.name}
            </Link>
            {g.leader ? <span className="pt-muted">You lead this group</span> : null}
          </li>
        ))}
      </ul>
    </PortalShell>
  );
}
