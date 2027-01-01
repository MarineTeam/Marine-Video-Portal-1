import Head from 'next/head';
import AppShell from './AppShell';
import { useSiteName } from './BrandingProvider';

// The page frame the feature pages use, in this repo's own shell. Takes the
// props lib/portal.js pageViewer() returns.
export default function PortalShell({ isAdmin, title, children }) {
  const siteName = useSiteName();
  return (
    <AppShell isAdmin={isAdmin}>
      <Head>
        <title>{`${title} · ${siteName}`}</title>
      </Head>
      <h1 className="pt-page-title">{title}</h1>
      {children}
    </AppShell>
  );
}
