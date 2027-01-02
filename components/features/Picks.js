import { useEffect, useState } from 'react';
import { fetchJson } from '../../lib/features/fetchJson';
import VideoGrid from './VideoGrid';

const WHY = { series: 'Next in', speakers: 'More from', topics: 'More about', group: 'Popular in your group' };

// A few videos chosen for this person, each saying why. Absent when there is
// nothing to go by yet.
export default function Picks({ most = 4 }) {
  const [picks, setPicks] = useState([]);
  useEffect(() => {
    let cancelled = false;
    fetchJson('/api/picks')
      .then((data) => {
        if (!cancelled) setPicks(data.picks);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, []);
  if (!picks.length) return null;
  return (
    <section>
      <h2 className="pt-title pt-gap">Picked for you</h2>
      <VideoGrid
        videos={picks.slice(0, most)}
        note={({ why }) => (
          <span className="pt-muted pt-why">
            <span>{WHY[why.kind]}</span> <span translate="no">{why.name}</span>
          </span>
        )}
      />
    </section>
  );
}
