import { useEffect, useState } from 'react';
import PortalShell from '../../components/PortalShell';
import { fetchJson } from '../../lib/features/fetchJson';
import { withMonitorPage } from '../../lib/monitor';
import { pageViewer, siteName } from '../../lib/portal';

async function gssp(context) {
  const page = await pageViewer(context);
  return page.props
    ? { props: { ...page.props, id: String(context.params.id), from: (await siteName().catch(() => null)) || '' } }
    : page;
}

export const getServerSideProps = withMonitorPage(gssp);

export default function CertificatePage({ id, from, ...shell }) {
  const [certificate, setCertificate] = useState(null);
  const [error, setError] = useState('');
  useEffect(() => {
    fetchJson(`/api/course?certificate=${encodeURIComponent(id)}`)
      .then((data) => setCertificate(data.certificate))
      .catch((err) => setError(err.message === 'Not found' ? 'There is no certificate here.' : err.message));
  }, [id]);
  return (
    <PortalShell {...shell} title="Certificate">
      {error ? <p className="pt-error">{error}</p> : null}
      {!certificate && !error ? <p className="pt-muted">Loading…</p> : null}
      {certificate ? (
        <>
          <section className="pt-certificate">
            <p>Certificate of completion</p>
            <p className="pt-certificate-name" translate="no">
              {certificate.name}
            </p>
            <p>has completed</p>
            <p className="pt-certificate-course" translate="no">
              {certificate.title}
            </p>
            <p translate="no">
              {[from, new Date(certificate.at).toLocaleDateString(undefined, { day: 'numeric', month: 'long', year: 'numeric' })]
                .filter(Boolean)
                .join(' · ')}
            </p>
          </section>
          <p className="pt-gap pt-noprint">
            <button type="button" className="btn btn-primary btn-sm" onClick={() => window.print()}>
              Print or save as PDF
            </button>
          </p>
        </>
      ) : null}
    </PortalShell>
  );
}
