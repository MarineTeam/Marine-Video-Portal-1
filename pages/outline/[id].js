import { useEffect, useState } from 'react';
import Link from 'next/link';
import PortalShell from '../../components/PortalShell';
import { fetchJson } from '../../lib/features/fetchJson';
import { withMonitorPage } from '../../lib/monitor';
import { pageViewer } from '../../lib/portal';
import { watchHref } from '../../lib/watchPath';

async function gssp(context) {
  const page = await pageViewer(context);
  return page.props ? { props: { ...page.props, id: String(context.params.id) } } : page;
}

export const getServerSideProps = withMonitorPage(gssp);

// One person's filled-in notes, laid out for paper.
export default function OutlinePage({ id, ...shell }) {
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  useEffect(() => {
    fetchJson(`/api/outline?video=${encodeURIComponent(id)}`)
      .then(setData)
      .catch((err) => setError(err.message === 'Not found' ? 'There are no notes here for you.' : err.message));
  }, [id]);
  const outline = data?.outline;
  return (
    <PortalShell {...shell} title="Sermon notes">
      {error || (data && !outline) ? <p className="pt-error">{error || 'There are no notes here for you.'}</p> : null}
      {!data && !error ? <p className="pt-muted">Loading…</p> : null}
      {outline ? (
        <>
          <p className="pt-row pt-noprint">
            <button type="button" className="btn btn-primary btn-sm" onClick={() => window.print()}>
              Print or save as PDF
            </button>
            <Link href={watchHref(id)} className="pt-link">
              Back to the video
            </Link>
          </p>
          <section className="pt-paper" translate="no">
            <h2>{data.title}</h2>
            {outline.lines.map((line, n) => {
              const Tag = line.heading ? 'h3' : 'p';
              return (
                <Tag key={n}>
                  {line.parts.map((part, i) =>
                    typeof part === 'string' ? (
                      <span key={i}>{part}</span>
                    ) : (
                      <span key={i} className="pt-filled" style={{ minWidth: `${part.size}ch` }}>
                        {outline.answers[part.blank]}
                      </span>
                    )
                  )}
                </Tag>
              );
            })}
            {outline.extra ? <p className="pt-text">{outline.extra}</p> : null}
          </section>
        </>
      ) : null}
    </PortalShell>
  );
}
