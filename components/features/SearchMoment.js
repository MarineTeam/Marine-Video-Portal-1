import { useEffect, useState } from 'react';
import { fetchJson } from '../../lib/features/fetchJson';
import { clock } from '../../lib/features/util';
import { watchHref } from '../../lib/watchPath';

// Where each search result says the search phrase. The results are already on
// screen; this fills in behind them, and a failure leaves them as they were.
export function useMoments(query, ids) {
  const [found, setFound] = useState({ query: '', moments: {} });
  const list = ids.slice(0, 30).join(',');
  useEffect(() => {
    if (!query || query.length < 3 || !list) return undefined;
    let cancelled = false;
    // A short wait, for pages whose search box changes on every keystroke.
    const timer = setTimeout(() => {
      fetchJson(`/api/search-moments?${new URLSearchParams({ q: query, ids: list })}`)
        .then((data) => {
          if (!cancelled) setFound({ query, moments: data.moments || {} });
        })
        .catch(() => {});
    }, 300);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [query, list]);
  // Moments for an earlier search are not moments for this one.
  return found.query === query ? found.moments : {};
}

export const momentHref = (guid, moment) => `${watchHref(guid)}${moment ? `?t=${moment.at}` : ''}`;

export default function SearchMoment({ moment }) {
  if (!moment) return null;
  return (
    <span className="pt-moment">
      <span className="pt-moment-at">{clock(moment.at)}</span>
      <span lang={moment.lang}>“{moment.text}”</span>
    </span>
  );
}
