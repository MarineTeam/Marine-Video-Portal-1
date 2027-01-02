import { useEffect, useRef, useState } from 'react';
import Head from 'next/head';
import { checkSaved, keepPageOffline, removeSaved, savedItems } from '../lib/features/offline';

// Recordings saved on this device.
//
// The one page with no getServerSideProps, on purpose: it is built ahead of
// time, the same for everybody, so the service worker may keep a copy for when
// there is no connection (public/sw-offline.js). It must stay free of anything
// about the person; what they saved is read from their own device.
export default function Downloads() {
  const [items, setItems] = useState(null);
  const [playing, setPlaying] = useState(null);
  const [error, setError] = useState('');
  const address = useRef('');
  const supported = () => setError('This browser cannot keep files.');
  useEffect(() => {
    savedItems().then(setItems).catch(supported);
    // Listed at once, then checked, so a slow connection hides nothing.
    checkSaved().then(setItems).catch(() => {});
    keepPageOffline().catch(() => {});
    return () => URL.revokeObjectURL(address.current);
  }, []);
  const play = (item) => {
    URL.revokeObjectURL(address.current);
    address.current = URL.createObjectURL(item.blob);
    setPlaying({ guid: item.guid, url: address.current });
  };
  const remove = async (item) => {
    await removeSaved(item.guid);
    if (playing?.guid === item.guid) setPlaying(null);
    setItems(await savedItems());
  };
  return (
    <main className="pt-page">
      <Head>
        <title>Downloads</title>
      </Head>
      <h1 className="pt-page-title">Downloads</h1>
      <p>
        {/* A full page load: with no connection, moving within the app would fail. */}
        <a href="/" className="pt-link">
          Back to the library
        </a>
      </p>
      <p className="pt-muted">
        Saved on this device only, and playable without a connection. Each is removed when you can no longer watch the video,
        or after 30 days without going online here.
      </p>
      {error ? <p className="pt-error">{error}</p> : null}
      {items?.length === 0 ? <p>Nothing saved yet. Look for “Save for offline” under a video.</p> : null}
      <ul className="pt-list">
        {(items || []).map((item) => (
          <li key={item.guid} className="card pt-card">
            <div className="pt-row">
              <span className="pt-grow" translate="no">
                {item.title} <span className="pt-muted">{Math.max(1, Math.round(item.blob.size / 1048576))} MB</span>
              </span>
              <button type="button" className="btn btn-primary btn-sm" onClick={() => play(item)}>
                Play
              </button>
              <button type="button" className="btn btn-ghost btn-sm" onClick={() => remove(item)}>
                Remove
              </button>
            </div>
            {playing?.guid === item.guid ? (
              item.kind === 'video' ? (
                <video className="pt-video-file" src={playing.url} controls autoPlay playsInline />
              ) : (
                <audio className="pt-audio" src={playing.url} controls autoPlay />
              )
            ) : null}
          </li>
        ))}
      </ul>
    </main>
  );
}
