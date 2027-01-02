import Link from 'next/link';
import { clock } from '../../lib/features/util';
import { watchHref } from '../../lib/watchPath';

// Videos as cards. Thumbnail addresses are signed and short-lived, so they are
// plain images: nothing may resize or cache them on the way.
// `note` may say something under one.
export default function VideoGrid({ videos, note = null, query = '' }) {
  return (
    <div className="pt-grid">
      {videos.map((v) => (
        <Link key={v.guid} href={`${watchHref(v.guid)}${query}`} className="card pt-video">
          {v.thumbnail ? <img src={v.thumbnail} alt="" loading="lazy" /> : null}
          <strong translate="no">{v.title}</strong>
          <span className="pt-muted" translate="no">
            {[v.speakers.join(', '), v.length ? clock(v.length) : '', v.finished ? '✓' : ''].filter(Boolean).join(' · ')}
          </span>
          {note ? note(v) : null}
        </Link>
      ))}
    </div>
  );
}
