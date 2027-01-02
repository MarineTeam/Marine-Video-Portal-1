import { Fragment, useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { fetchJson } from '../../lib/features/fetchJson';

const SAVE_AFTER_MS = 1500;

// Sermon notes with gaps. What is typed is saved by itself a moment later, and
// when the page is left.
export function useOutline(videoId) {
  const [data, setData] = useState(null);
  const [status, setStatus] = useState('');
  const timer = useRef(null);
  const waiting = useRef(null);
  useEffect(() => {
    let cancelled = false;
    fetchJson(`/api/outline?video=${encodeURIComponent(videoId)}`)
      .then((next) => {
        if (!cancelled) setData(next);
      })
      .catch(() => {
        if (!cancelled) setData({ outline: null });
      });
    return () => {
      cancelled = true;
    };
  }, [videoId]);
  const flush = useCallback(() => {
    clearTimeout(timer.current);
    const body = waiting.current;
    if (!body) return;
    waiting.current = null;
    fetch('/api/outline', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body), keepalive: true })
      .then((res) => {
        if (!res.ok) throw new Error();
        if (!waiting.current) setStatus('Saved');
      })
      .catch(() => {
        // Kept, and sent with the next change.
        waiting.current = waiting.current || body;
        setStatus('Could not save. It will be tried again with your next change.');
      });
  }, []);
  useEffect(() => {
    window.addEventListener('pagehide', flush);
    return () => {
      window.removeEventListener('pagehide', flush);
      flush();
    };
  }, [flush]);
  const change = (patch) => {
    const outline = { ...data.outline, ...patch };
    setData({ ...data, outline });
    waiting.current = { video: videoId, answers: outline.answers, extra: outline.extra };
    setStatus('Saving…');
    clearTimeout(timer.current);
    timer.current = setTimeout(flush, SAVE_AFTER_MS);
  };
  return { data, status, change };
}

export function OutlineBody({ outline, change, words }) {
  const fill = (i, value) => change({ answers: outline.answers.map((a, n) => (n === i ? value : a)) });
  return (
    <div className="pt-outline" translate="no">
      {outline.lines.map((line, n) => {
        const Tag = line.heading ? 'h3' : 'p';
        return (
          <Tag key={n}>
            {line.parts.map((part, i) =>
              typeof part === 'string' ? (
                <Fragment key={i}>{part}</Fragment>
              ) : (
                <span key={i}>
                  <input
                    className="pt-blank"
                    style={{ width: `${part.size}ch` }}
                    maxLength={200}
                    aria-label={`${part.blank + 1}`}
                    value={outline.answers[part.blank] || ''}
                    onChange={(e) => fill(part.blank, e.target.value)}
                  />
                  {words ? <span className="pt-word"> {words[part.blank]}</span> : null}
                </span>
              )
            )}
          </Tag>
        );
      })}
    </div>
  );
}

// Beside the player.
export default function Outline({ videoId }) {
  const { data, status, change } = useOutline(videoId);
  const [words, setWords] = useState(null);
  const [error, setError] = useState('');
  if (!data?.outline) return null;
  const check = () =>
    words
      ? setWords(null)
      : fetchJson(`/api/outline?${new URLSearchParams({ video: videoId, words: '1' })}`)
          .then((d) => setWords(d.words))
          .catch((err) => setError(err.message));
  return (
    <details className="card pt-card" open>
      <summary>Sermon notes</summary>
      <OutlineBody outline={data.outline} change={change} words={words} />
      <label className="pt-field">
        Anything else you want to remember
        <textarea className="input pt-textarea" rows={2} maxLength={5000} value={data.outline.extra} onChange={(e) => change({ extra: e.target.value })} />
      </label>
      <div className="pt-row">
        <button type="button" className="btn btn-ghost btn-sm" onClick={check}>
          {words ? 'Hide the missing words' : 'Show the missing words'}
        </button>
        <Link href={`/outline/${videoId}`} className="btn btn-ghost btn-sm">
          Print or save
        </Link>
        <span className="pt-muted" role="status">
          {status || 'Only you can see what you fill in.'}
        </span>
      </div>
      {error ? <p className="pt-error">{error}</p> : null}
    </details>
  );
}
