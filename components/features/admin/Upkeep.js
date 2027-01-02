// The Tools tab's other sections: comments, transcripts, drop-off, files.
import { useEffect, useState } from 'react';
import { fetchJson } from '../../../lib/features/fetchJson';
import { clock } from '../../../lib/features/util';
import { watchHref } from '../../../lib/watchPath';
import { when } from '../when';
import { Field, Status, useAction, useLoaded, VideoSelect } from './shared';

export function CommentList() {
  const { data, error, reload } = useLoaded('/api/admin/comments');
  const { busy, error: failed, run } = useAction();
  const act = (comment, method) =>
    run(async () => {
      if (method === 'DELETE' && !window.confirm(`Remove this comment by ${comment.name}? This cannot be undone.`)) return;
      const query = new URLSearchParams({ video: comment.video, id: comment.id });
      await fetchJson(
        method === 'DELETE' ? `/api/admin/comments?${query}` : '/api/admin/comments',
        method === 'DELETE' ? { method } : { method, body: { video: comment.video, id: comment.id } }
      );
      await reload();
    });
  const list = (comments) => (
    <ul className="pt-list">
      {comments.map((c) => (
        <li key={`${c.video}:${c.id}`}>
          <div className="pt-muted">
            {c.name}
            {c.email ? ` (${c.email})` : ''} on{' '}
            {c.title ? (
              <a href={watchHref(c.video)} className="pt-link">
                {c.title}
              </a>
            ) : (
              'a video that is no longer available'
            )}{' '}
            · {when(c.at)}
            {c.reports ? ` · reported by ${c.reports}` : ''}
          </div>
          <p className="pt-text">{c.text}</p>
          <div className="pt-row">
            <button type="button" className="btn btn-ghost btn-sm" disabled={busy} onClick={() => act(c, 'DELETE')}>
              Remove
            </button>
            {c.reports ? (
              <button type="button" className="btn btn-ghost btn-sm" disabled={busy} onClick={() => act(c, 'POST')}>
                Keep it
              </button>
            ) : null}
          </div>
        </li>
      ))}
    </ul>
  );
  if (!data) return <Status loading error={error} />;
  return (
    <>
      <Status error={error || failed} />
      <h3 className="pt-title">Reported</h3>
      {data.reported.length ? list(data.reported) : <p className="pt-muted">Nothing has been reported.</p>}
      <h3 className="pt-title">Latest</h3>
      {data.recent.length ? list(data.recent) : <p className="pt-muted">No comments yet.</p>}
      {data.total > data.recent.length ? (
        <p className="pt-muted">
          The newest {data.recent.length} of {data.total}.
        </p>
      ) : null}
    </>
  );
}

const PAGE = 50;

export function Transcripts({ videos }) {
  const [video, setVideo] = useState('');
  return (
    <>
      <p className="pt-muted">
        Fix what was misheard. This corrects the transcript people read and search here. The captions drawn on the video
        are bunny.net&apos;s own copy; when you are done, send them the corrected words from Translations.
      </p>
      <VideoSelect videos={videos} value={video} onChange={setVideo} />
      {video ? <TranscriptEditor key={video} video={video} /> : null}
    </>
  );
}

function TranscriptEditor({ video }) {
  const [lang, setLang] = useState('');
  const { data, error, reload } = useLoaded(`/api/admin/transcript?${new URLSearchParams({ video, lang })}`);
  const { busy, error: failed, run } = useAction();
  const [edits, setEdits] = useState({}); // line number -> new words
  const [filter, setFilter] = useState('');
  const [page, setPage] = useState(0);
  const [find, setFind] = useState('');
  const [replacement, setReplacement] = useState('');
  const [message, setMessage] = useState('');
  if (!data) return <Status loading error={error} />;
  if (!data.cues.length) return <p>This video has no transcript.</p>;

  const needle = filter.trim().toLowerCase();
  const lines = data.cues
    .map((cue, index) => ({ ...cue, index }))
    .filter((cue) => !needle || cue.text.toLowerCase().includes(needle));
  const shown = lines.slice(page * PAGE, (page + 1) * PAGE);
  const changed = Object.entries(edits).filter(([index, text]) => text !== data.cues[index].text);
  const send = (body) => fetchJson('/api/admin/transcript', { method: 'POST', body: { video, lang: data.lang, ...body } });

  const save = () =>
    run(async () => {
      const result = await send({
        edits: changed.map(([index, to]) => ({ index: Number(index), from: data.cues[index].text, to })),
      });
      setEdits({});
      setMessage(`Saved ${result.changed} ${result.changed === 1 ? 'line' : 'lines'}.`);
      await reload();
    });
  const replaceAll = (event) => {
    event.preventDefault();
    run(async () => {
      const { changed: count, sample } = await send({ find, replacement, preview: true });
      if (!count) return setMessage(`"${find}" is not in this transcript.`);
      const example = sample?.[0] ? `\n\nFor example:\n${sample[0].to}` : '';
      if (!window.confirm(`Change ${count} ${count === 1 ? 'line' : 'lines'}?${example}`)) return undefined;
      const result = await send({ find, replacement });
      setMessage(`Changed ${result.changed} ${result.changed === 1 ? 'line' : 'lines'}.`);
      return reload();
    });
  };

  return (
    <div>
      {data.languages.length > 1 ? (
        <Field label="Language">
          <select
            className="input"
            value={data.lang || ''}
            onChange={(e) => {
              setLang(e.target.value);
              setEdits({});
              setPage(0);
            }}
          >
            {data.languages.map((code) => (
              <option key={code}>{code}</option>
            ))}
          </select>
        </Field>
      ) : null}
      <form className="pt-row" onSubmit={replaceAll}>
        <Field label="Everywhere it says">
          <input className="input" value={find} onChange={(e) => setFind(e.target.value)} />
        </Field>
        <Field label="make it say">
          <input className="input" value={replacement} onChange={(e) => setReplacement(e.target.value)} />
        </Field>
        <button type="submit" className="btn btn-ghost btn-sm" disabled={busy || !find.trim() || changed.length > 0}>
          Replace
        </button>
      </form>
      <Field label="Show lines containing">
        <input
          className="input"
          value={filter}
          onChange={(e) => {
            setFilter(e.target.value);
            setPage(0);
          }}
        />
      </Field>
      <div className="pt-list">
        {shown.map((cue) => (
          <label key={cue.index} className="pt-cue">
            <span className="pt-muted">{clock(cue.start)}</span>
            <input
              className="input"
              maxLength={500}
              value={edits[cue.index] ?? cue.text}
              onChange={(e) => setEdits((all) => ({ ...all, [cue.index]: e.target.value }))}
            />
          </label>
        ))}
      </div>
      <div className="pt-row pt-gap">
        <button type="button" className="btn btn-primary btn-sm" disabled={busy || !changed.length} onClick={save}>
          {changed.length ? `Save ${changed.length} ${changed.length === 1 ? 'change' : 'changes'}` : 'Save changes'}
        </button>
        <button type="button" className="btn btn-ghost btn-sm" disabled={page === 0} onClick={() => setPage(page - 1)}>
          Earlier
        </button>
        <button type="button" className="btn btn-ghost btn-sm" disabled={(page + 1) * PAGE >= lines.length} onClick={() => setPage(page + 1)}>
          Later
        </button>
        <span className="pt-muted" role="status">
          {message || `${lines.length} lines`}
        </span>
      </div>
      <Status error={error || failed} />
    </div>
  );
}

export function DropOff({ videos }) {
  const [video, setVideo] = useState('');
  return (
    <>
      <p className="pt-muted">How many viewers played each part of a video. Staff are not counted.</p>
      <VideoSelect videos={videos} value={video} onChange={setVideo} />
      {video ? <DropOffChart key={video} video={video} /> : null}
    </>
  );
}

// One series, so one colour and no legend. Each column is a button the full
// height of the chart: a bar for the last few viewers is too small to point at,
// and the same number has to be reachable from the keyboard. The table below
// it holds every value.
function DropOffChart({ video }) {
  const { data, error } = useLoaded(`/api/admin/dropoff?video=${encodeURIComponent(video)}`);
  const [at, setAt] = useState(null);
  if (!data) return <Status loading error={error} />;
  const most = Math.max(...data.slices);
  if (!most) return <p>Nobody has watched this since viewing was first recorded.</p>;
  const part = (i) =>
    data.length
      ? `${clock((i / data.slices.length) * data.length)} to ${clock(((i + 1) / data.slices.length) * data.length)}`
      : `${i * 5}% to ${(i + 1) * 5}%`;
  const people = (n) => `${n} ${n === 1 ? 'viewer' : 'viewers'}`;
  return (
    <div>
      <p role="status">{at === null ? `Up to ${people(most)}.` : `${part(at)}: ${people(data.slices[at])}`}</p>
      <div className="pt-chart" onMouseLeave={() => setAt(null)}>
        {data.slices.map((count, i) => (
          <button
            key={i}
            type="button"
            aria-label={`${part(i)}: ${people(count)}`}
            onMouseEnter={() => setAt(i)}
            onFocus={() => setAt(i)}
            onClick={() => setAt(i)}
          >
            <span style={{ height: `${(count / most) * 100}%` }} />
          </button>
        ))}
      </div>
      <div className="pt-axis pt-muted">
        <span>{data.length ? '0:00' : 'Start'}</span>
        <span>{data.length ? clock(data.length) : 'End'}</span>
      </div>
      <details>
        <summary>As a table</summary>
        <table className="pt-table">
          <thead>
            <tr>
              <th>Part</th>
              <th>Viewers</th>
            </tr>
          </thead>
          <tbody>
            {data.slices.map((count, i) => (
              <tr key={i}>
                <td>{part(i)}</td>
                <td>{count}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </details>
    </div>
  );
}

function download(name, content, type) {
  const url = URL.createObjectURL(content instanceof Blob ? content : new Blob([content], { type }));
  const link = document.createElement('a');
  link.href = url;
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
}

export function Exports({ exports }) {
  const { busy, error, run } = useAction();
  const get = (type) =>
    run(async () => {
      const res = await fetch(`/api/admin/export?type=${type}`);
      if (!res.ok) throw new Error((await res.json().catch(() => null))?.error || 'Could not build the file');
      download(`${type}-${new Date().toISOString().slice(0, 10)}.csv`, await res.blob());
    });
  return (
    <>
      <p className="pt-muted">
        Files for a spreadsheet. They hold people&apos;s email addresses, so keep them as carefully as you would the
        portal itself.
      </p>
      <div className="pt-row">
        {exports.map((e) => (
          <button key={e.type} type="button" className="btn btn-ghost btn-sm" disabled={busy} onClick={() => get(e.type)}>
            {e.label}
          </button>
        ))}
        {busy ? <span className="pt-muted">Building the file…</span> : null}
      </div>
      <Status error={error} />
    </>
  );
}

// Parts small enough for one request.
export function partsOf(entries, maxBytes = 2500000) {
  const parts = [];
  let size = Infinity;
  for (const entry of entries) {
    const bytes = new Blob([JSON.stringify(entry)]).size;
    if (size + bytes > maxBytes || parts[parts.length - 1]?.length >= 500) {
      parts.push([]);
      size = 0;
    }
    parts[parts.length - 1].push(entry);
    size += bytes;
  }
  return parts;
}

// The encrypted copies the daily job makes.
function WeeklyBackups() {
  const { data, error, reload } = useLoaded('/api/admin/backup-store');
  const { busy, error: failed, run } = useAction();
  const [message, setMessage] = useState('');
  const now = () =>
    run(async () => {
      setMessage('Making a backup…');
      try {
        const { items } = await fetchJson('/api/admin/backup-store', { method: 'POST' });
        setMessage(`Stored ${items} items.`);
      } catch (err) {
        setMessage('');
        throw err;
      }
      await reload();
    });
  const get = (name) =>
    run(async () => {
      const res = await fetch(`/api/admin/backup-store?name=${encodeURIComponent(name)}`);
      if (!res.ok) throw new Error((await res.json().catch(() => null))?.error || 'Could not open the backup');
      download(name.replace(/backup$/, 'json'), await res.blob());
    });
  return (
    <>
      <h3 className="pt-title pt-gap">Weekly backups</h3>
      {data?.problem ? (
        <p className="pt-muted">Off: {data.problem}. The README says how to turn them on.</p>
      ) : (
        <p className="pt-muted">
          Made every week, encrypted, and kept in your file storage; the last eight are there. A downloaded one is not
          encrypted, and is the file Restore takes. Without BACKUP_KEY none can be opened, so keep it somewhere else too.
        </p>
      )}
      <Status loading={!data} error={error || failed} />
      {data && !data.problem ? (
        <>
          <ul className="pt-list">
            {data.backups.map((b) => (
              <li key={b.name} className="pt-row">
                <span className="pt-grow">
                  {b.name.replace(/^portal-(\d{4})(\d{2})(\d{2}).*$/, '$1-$2-$3')}{' '}
                  <span className="pt-muted">{Math.max(1, Math.round(b.size / 1024))} KB</span>
                </span>
                <button type="button" className="btn btn-ghost btn-sm" disabled={busy} onClick={() => get(b.name)}>
                  Download
                </button>
              </li>
            ))}
          </ul>
          <div className="pt-row">
            <button type="button" className="btn btn-ghost btn-sm" disabled={busy} onClick={now}>
              Make one now
            </button>
            <span role="status">{message}</span>
          </div>
        </>
      ) : null}
    </>
  );
}

export function Backup() {
  const { busy, error, run } = useAction();
  const [message, setMessage] = useState('');
  const [file, setFile] = useState(null);
  const [confirm, setConfirm] = useState('');
  // Leaving mid-restore would leave half of it done.
  useEffect(() => {
    if (!busy) return undefined;
    const warn = (event) => event.preventDefault();
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [busy]);

  const backUp = () =>
    run(async () => {
      const entries = new Map();
      let from = '';
      let format = '';
      do {
        const page = await fetchJson(`/api/admin/backup?from=${encodeURIComponent(from)}`);
        for (const entry of page.entries) entries.set(entry.name, entry);
        format = page.format;
        from = page.next;
        setMessage(`Reading… ${entries.size} items`);
      } while (from);
      const made = new Date().toISOString();
      download(
        `portal-backup-${made.slice(0, 10)}.json`,
        JSON.stringify({ format, made, entries: [...entries.values()] }),
        'application/json'
      );
      setMessage(`Saved ${entries.size} items to your downloads.`);
    });

  const restore = (event) => {
    event.preventDefault();
    run(async () => {
      setMessage('');
      let backup;
      try {
        backup = JSON.parse(await file.text());
      } catch {
        throw new Error('That file is not a backup');
      }
      if (!Array.isArray(backup?.entries) || !backup.entries.length) throw new Error('That file is not a backup');
      const parts = partsOf(backup.entries);
      let written = 0;
      for (let i = 0; i < parts.length; i += 1) {
        setMessage(`Restoring… ${written} of ${backup.entries.length}`);
        try {
          const result = await fetchJson('/api/admin/backup', {
            method: 'POST',
            body: { format: backup.format, confirm, entries: parts[i], last: i === parts.length - 1 },
          });
          written += result.written;
        } catch (err) {
          throw new Error(
            written ? `Stopped after ${written} of ${backup.entries.length} items: ${err.message}. It is safe to try again.` : err.message
          );
        }
      }
      setConfirm('');
      setMessage(`Restored ${written} items. Reload the page to see them.`);
    });
  };

  return (
    <>
      <h3 className="pt-title">Back up</h3>
      <p className="pt-muted">
        Everything the portal keeps itself: viewers, groups, roles, share links, settings, comments, notes, watch
        history. Not the videos or transcripts, which bunny.net holds, and not devices signed up for notifications or
        podcast links. The file holds personal information, including viewers&apos; private notes, so keep it somewhere safe.
      </p>
      <button type="button" className="btn btn-primary btn-sm" disabled={busy} onClick={backUp}>
        Download a backup
      </button>
      <WeeklyBackups />
      <h3 className="pt-title pt-gap">Restore</h3>
      <p className="pt-muted">
        Puts back everything in the file, replacing what is there now. That includes people you have removed and share
        links you have revoked since it was made. Anything added since that the file does not mention stays.
      </p>
      <form className="pt-form" onSubmit={restore}>
        <Field label="Backup file">
          <input className="input" type="file" accept="application/json,.json" onChange={(e) => setFile(e.target.files?.[0] || null)} />
        </Field>
        <Field label="Type RESTORE to confirm">
          <input className="input" value={confirm} autoComplete="off" onChange={(e) => setConfirm(e.target.value)} />
        </Field>
        <div>
          <button type="submit" className="btn btn-ghost btn-sm" disabled={busy || !file || confirm !== 'RESTORE'}>
            Restore
          </button>
        </div>
      </form>
      {message ? <p role="status">{message}</p> : null}
      <Status error={error} />
    </>
  );
}
