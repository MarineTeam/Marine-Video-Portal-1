import Link from 'next/link';
import { clock } from '../../lib/features/util';
import { watchHref } from '../../lib/watchPath';

// Videos as cards. Thumbnail addresses are signed and short-lived, so they are
// plain images: nothing may resize or cache them on the way.
export default function VideoGrid({ videos }) {
  return (
    <div className="pt-grid">
      {videos.map((v) => (
        <Link key={v.guid} href={watchHref(v.guid)} className="card pt-video" translate="no">
          {v.thumbnail ? <img src={v.thumbnail} alt="" loading="lazy" /> : null}
          <strong>{v.title}</strong>
          <span className="pt-muted">
            {[v.speakers.join(', '), v.length ? clock(v.length) : '', v.finished ? '✓' : ''].filter(Boolean).join(' · ')}
          </span>
        </Link>
      ))}
    </div>
  );
}
