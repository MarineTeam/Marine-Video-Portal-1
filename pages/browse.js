import { useEffect, useMemo, useState } from 'react';
import { useRouter } from 'next/router';
import Link from 'next/link';
import PortalShell from '../components/PortalShell';
import VideoGrid from '../components/features/VideoGrid';
import { fetchJson } from '../lib/features/fetchJson';
import { withMonitorPage } from '../lib/monitor';
import { pageViewer } from '../lib/portal';

export const getServerSideProps = withMonitorPage(pageViewer);

const AT_ONCE = 60;

export default function Browse(shell) {
  const router = useRouter();
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [shown, setShown] = useState(AT_ONCE);
  useEffect(() => {
    fetchJson('/api/browse')
      .then(setData)
      .catch((err) => setError(err.message));
  }, []);
  const pick = (name) => (typeof router.query[name] === 'string' ? router.query[name] : '');
  const speaker = pick('speaker');
  const topic = pick('topic');
  const videos = useMemo(
    () => (data?.videos || []).filter((v) => (!speaker || v.speakers.includes(speaker)) && (!topic || v.topics.includes(topic))),
    [data, speaker, topic]
  );
  // Kept in the address, so a filtered view can be linked to and gone back to.
  const choose = (name, value) => {
    const { [name]: was, ...rest } = router.query;
    setShown(AT_ONCE);
    if (was !== value) router.replace({ query: value ? { ...rest, [name]: value } : rest }, undefined, { shallow: true });
  };
  return (
    <PortalShell {...shell} title="Speakers and topics">
      {error ? <p className="pt-error">{error}</p> : null}
      {!data && !error ? <p className="pt-muted">Loading…</p> : null}
      {data ? (
        <>
          <div className="pt-row">
            {[
              ['speaker', 'Speaker', 'Every speaker', data.speakers, speaker],
              ['topic', 'Topic', 'Every topic', data.topics, topic],
            ].map(([name, label, every, options, value]) => (
              <label key={name} className="pt-field pt-grow">
                {label}
                <select className="input" value={value} onChange={(e) => choose(name, e.target.value)}>
                  <option value="">{every}</option>
                  {options.map((o) => (
                    <option key={o.name} value={o.name} translate="no">
                      {`${o.name} (${o.count})`}
                    </option>
                  ))}
                </select>
              </label>
            ))}
          </div>
          {speaker ? (
            <p>
              <Link href={`/speakers/${encodeURIComponent(speaker)}`} className="pt-link">
                About this speaker
              </Link>
            </p>
          ) : null}
          <p className="pt-muted" role="status">
            {videos.length} {videos.length === 1 ? 'video' : 'videos'}
          </p>
          <VideoGrid videos={videos.slice(0, shown)} />
          {videos.length > shown ? (
            <p className="pt-gap">
              <button type="button" className="btn btn-ghost btn-sm" onClick={() => setShown(shown + AT_ONCE)}>
                Show more
              </button>
            </p>
          ) : null}
        </>
      ) : null}
    </PortalShell>
  );
}
