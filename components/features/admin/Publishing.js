// The Tools tab's sections about getting a video ready: details for new ones,
// translated captions, and recordings arriving by themselves.
import { useEffect, useState } from 'react';
import { fetchJson } from '../../../lib/features/fetchJson';
import { clock } from '../../../lib/features/util';
import { when } from '../when';
import { Field, Status, useAction, useLoaded, VideoSelect } from './shared';

const names = (text) => text.split(',').map((name) => name.trim()).filter(Boolean);

export function Prepare() {
  const { data, error, reload } = useLoaded('/api/admin/prepare');
  const [open, setOpen] = useState('');
  const { busy, error: failed, run } = useAction();
  if (!data) return <Status loading error={error} />;
  const skip = (v) =>
    run(async () => {
      await fetchJson('/api/admin/prepare', { method: 'POST', body: { video: v.guid, done: true } });
      await reload();
    });
  return (
    <>
      <p className="pt-muted">
        Videos nobody has described yet. {data.ai
          ? 'A draft of the title, summary, chapters, speaker, topics and discussion questions is written from the transcript, for you to change and save in one go. Viewers see nothing until you save. Drafting sends the transcript to Anthropic’s AI, and costs a little each time.'
          : 'Fill in the title, summary, chapters, speaker, topics and discussion questions in one place. To have them drafted for you, set up the AI (see the README).'}
      </p>
      <Status error={failed || error} />
      {data.videos.length ? null : <p>Everything has been looked after.</p>}
      <ul className="pt-list">
        {data.videos.map((v) => (
          <li key={v.guid}>
            <div className="pt-row">
              <span className="pt-grow">
                <strong>{v.title}</strong>{' '}
                <span className="pt-muted">{[v.dateUploaded ? when(v.dateUploaded) : '', v.transcript ? '' : 'no transcript yet'].filter(Boolean).join(' · ')}</span>
              </span>
              <button type="button" className="btn btn-ghost btn-sm" aria-expanded={open === v.guid} onClick={() => setOpen(open === v.guid ? '' : v.guid)}>
                {open === v.guid ? 'Close' : 'Get it ready'}
              </button>
              <button type="button" className="btn btn-ghost btn-sm" disabled={busy} onClick={() => skip(v)} aria-label={`Leave ${v.title} as it is`}>
                Leave as it is
              </button>
            </div>
            {open === v.guid ? (
              <Details
                video={v}
                ai={data.ai && v.transcript}
                onSaved={() => {
                  setOpen('');
                  reload();
                }}
              />
            ) : null}
          </li>
        ))}
      </ul>
    </>
  );
}

function Details({ video, ai, onSaved }) {
  const [form, setForm] = useState({ title: video.title, summary: '', speakers: '', topics: '', chapters: '', questions: '' });
  const [message, setMessage] = useState('');
  const { busy, error, run } = useAction();
  const set = (patch) => setForm((f) => ({ ...f, ...patch }));
  const post = (body) => fetchJson('/api/admin/prepare', { method: 'POST', body: { video: video.guid, ...body } });
  const draft = () =>
    run(async () => {
      setMessage('Writing a draft. This can take most of a minute…');
      try {
        const { draft: made } = await post({ draft: true });
        setForm({ ...made, speakers: made.speakers.join(', '), topics: made.topics.join(', ') });
        setMessage('A draft. Check it against the video before saving.');
      } catch (err) {
        setMessage('');
        throw err;
      }
    });
  const save = (event) => {
    event.preventDefault();
    run(async () => {
      await post({ save: { ...form, speakers: names(form.speakers), topics: names(form.topics) } });
      onSaved();
    });
  };
  return (
    <form className="pt-form" onSubmit={save}>
      {ai ? (
        <div className="pt-row pt-gap">
          <button type="button" className="btn btn-primary btn-sm" disabled={busy} onClick={draft}>
            Draft everything
          </button>
          <span role="status">{message}</span>
        </div>
      ) : null}
      <Field label="Title">
        <input className="input" required maxLength={200} value={form.title} onChange={(e) => set({ title: e.target.value })} />
      </Field>
      <Field label="Summary">
        <textarea className="input" rows={6} maxLength={3000} value={form.summary} onChange={(e) => set({ summary: e.target.value })} />
      </Field>
      <Field label="Speakers, with commas between">
        <input className="input" value={form.speakers} onChange={(e) => set({ speakers: e.target.value })} />
      </Field>
      <Field label="Topics, with commas between">
        <input className="input" value={form.topics} onChange={(e) => set({ topics: e.target.value })} />
      </Field>
      <Field label="Chapters, one to a line, such as 12:30 The second half">
        <textarea className="input" rows={6} value={form.chapters} onChange={(e) => set({ chapters: e.target.value })} />
      </Field>
      <Field label="Discussion questions, one to a line">
        <textarea className="input" rows={5} maxLength={5000} value={form.questions} onChange={(e) => set({ questions: e.target.value })} />
      </Field>
      <p className="pt-muted">Anything left empty stays as it is now.</p>
      <div className="pt-row">
        <button type="submit" className="btn btn-primary btn-sm" disabled={busy}>
          Save all of it
        </button>
      </div>
      <Status error={error} />
    </form>
  );
}

// --- Captions -----------------------------------------------------------------

export function Captions({ videos }) {
  const [video, setVideo] = useState('');
  return (
    <>
      <p className="pt-muted">
        Translate a transcript, check it, and it appears as captions in the player and beside the video for people who read
        that language. Corrected the original? Send it to the player from here too.
      </p>
      <VideoSelect videos={videos} value={video} onChange={setVideo} />
      {video ? <CaptionEditor key={video} video={video} /> : null}
    </>
  );
}

const PAGE = 50;

function CaptionEditor({ video }) {
  const { data, error, reload } = useLoaded(`/api/admin/captions?video=${encodeURIComponent(video)}`);
  const { busy, error: failed, run } = useAction();
  const [spoken, setSpoken] = useState('en');
  const [to, setTo] = useState('es');
  const [message, setMessage] = useState('');
  const [draft, setDraft] = useState(null);
  const [edits, setEdits] = useState({});
  const [page, setPage] = useState(0);
  if (!data) return <Status loading error={error} />;
  if (!data.transcript) return <p>This video has no transcript. Transcribe it first.</p>;
  const from = data.original || spoken;
  const post = (body) => fetchJson('/api/admin/captions', { method: 'POST', body: { video, ...body } });
  const label = (code) => data.offered[code] || code;
  const options = Object.entries(data.offered).map(([code, name]) => (
    <option key={code} value={code}>
      {name}
    </option>
  ));
  const translate = () =>
    run(async () => {
      try {
        let progress;
        do {
          progress = await post({ from, to });
          setMessage(`Translating… ${Math.round((progress.done / progress.total) * 100)}%`);
        } while (progress.done < progress.total);
        setEdits({});
        setPage(0);
        setDraft(await fetchJson(`/api/admin/captions?${new URLSearchParams({ video, draft: to })}`));
        setMessage('Done. Read it through, change what is wrong, then publish it.');
      } catch (err) {
        setMessage('What is done so far is kept for a week. Press Translate to go on.');
        throw err;
      }
    });
  const publish = () =>
    run(async () => {
      const { inPlayer } = await post({ save: to, edits: Object.entries(edits).map(([index, text]) => ({ index: Number(index), text })) });
      setDraft(null);
      setMessage(
        inPlayer
          ? `Published in ${label(to)}.`
          : `Published beside the video in ${label(to)}, but the player did not take the captions. Use Send to the player below to try again.`
      );
      await reload();
    });
  const discard = () => {
    if (!window.confirm('Discard this translation?')) return;
    run(async () => {
      await post({ discard: to });
      setDraft(null);
      setMessage('');
    });
  };
  const send = (code) =>
    run(async () => {
      await post({ send: code });
      setMessage(`The player now has these words in ${label(code)}.`);
      await reload();
    });
  return (
    <div>
      {data.original ? (
        <p>
          In {data.languages.map(label).join(', ')}. It was spoken in {label(data.original)}.
        </p>
      ) : (
        <Field label="Spoken in">
          <select className="input" value={spoken} disabled={Boolean(draft)} onChange={(e) => setSpoken(e.target.value)}>
            {options}
          </select>
        </Field>
      )}
      <div className="pt-row">
        {(data.languages.length ? data.languages : [spoken]).map((code) => (
          <button key={code} type="button" className="btn btn-ghost btn-sm" disabled={busy} onClick={() => send(code)}>
            Send to the player: {label(code)}
          </button>
        ))}
      </div>
      {data.ai ? (
        <div className="pt-row">
          <Field label="Translate into">
            <select className="input" value={to} disabled={busy || Boolean(draft)} onChange={(e) => setTo(e.target.value)}>
              {options}
            </select>
          </Field>
          <button type="button" className="btn btn-primary btn-sm" disabled={busy || Boolean(draft) || from === to} onClick={translate}>
            Translate
          </button>
        </div>
      ) : (
        <p className="pt-muted">To translate, set up the AI (see the README).</p>
      )}
      {data.ai ? <p className="pt-muted">Translating sends this video’s transcript to Anthropic’s AI, and costs more than a summary: every line is written out again.</p> : null}
      <p role="status">{message}</p>
      <Status error={failed || error} />
      {draft ? (
        <>
          <div className="pt-list">
            {draft.lines.slice(page * PAGE, (page + 1) * PAGE).map((line, i) => {
              const index = page * PAGE + i;
              return (
                <label key={index} className="pt-pair">
                  <span className="pt-muted">{clock(line.at)}</span>
                  <span>{line.original}</span>
                  <input className="input" lang={to} maxLength={500} value={edits[index] ?? line.text} onChange={(e) => setEdits((all) => ({ ...all, [index]: e.target.value }))} />
                </label>
              );
            })}
          </div>
          <div className="pt-row pt-gap">
            <button type="button" className="btn btn-ghost btn-sm" disabled={!page} onClick={() => setPage(page - 1)}>
              Earlier
            </button>
            <button type="button" className="btn btn-ghost btn-sm" disabled={(page + 1) * PAGE >= draft.lines.length} onClick={() => setPage(page + 1)}>
              Later
            </button>
            <span className="pt-muted">
              {clock(draft.lines[page * PAGE]?.at)}, {draft.lines.length} lines
            </span>
            <button type="button" className="btn btn-primary btn-sm" disabled={busy} onClick={publish}>
              Publish
            </button>
            <button type="button" className="btn btn-ghost btn-sm" disabled={busy} onClick={discard}>
              Discard
            </button>
          </div>
        </>
      ) : null}
    </div>
  );
}

// --- Recordings ---------------------------------------------------------------

const STATES = { waiting: 'bunny.net is fetching it', working: 'being processed', done: 'in the library', failed: 'did not work' };

export function Recordings() {
  const { data, error, reload } = useLoaded('/api/admin/recordings');
  const { busy, error: failed, run } = useAction();
  const [form, setForm] = useState({ title: '', url: '' });
  const [found, setFound] = useState(null);
  const moving = Boolean(data?.imports.some((i) => i.state === 'waiting' || i.state === 'working'));
  useEffect(() => {
    if (!moving) return undefined;
    const timer = setInterval(reload, 20000);
    return () => clearInterval(timer);
  }, [moving, reload]);
  if (!data) return <Status loading error={error} />;
  const look = () =>
    run(async () => {
      setFound((await fetchJson('/api/admin/recordings', { method: 'POST', body: { look: true } })).events);
      await reload();
    });
  const bring = (event) => {
    event.preventDefault();
    run(async () => {
      await fetchJson('/api/admin/recordings', { method: 'POST', body: form });
      setForm({ title: '', url: '' });
      await reload();
    });
  };
  const forget = (id) =>
    run(async () => {
      await fetchJson(`/api/admin/recordings?id=${encodeURIComponent(id)}`, { method: 'DELETE' });
      await reload();
    });
  const on = (ready) => (ready ? 'ready' : 'not set up (see the README)');
  return (
    <>
      <p className="pt-muted">
        When an event asks for it, its recording is fetched once it is over, added to the library, and sent to the people who
        signed up. Cloudflare Stream is {on(data.services.cloudflare)}; Vimeo is {on(data.services.vimeo)}. Streams from this
        library on bunny.net need nothing. YouTube does not allow it: download the recording from YouTube Studio and upload it.
      </p>
      <div className="pt-row">
        <button type="button" className="btn btn-primary btn-sm" disabled={busy} onClick={look}>
          {busy ? 'Looking…' : 'Look now'}
        </button>
        <span className="pt-muted">It also looks when someone opens the events page, and once a day.</span>
      </div>
      {found ? (
        <ul className="pt-list" role="status">
          {found.length ? found.map((e) => <li key={e.title}>{`${e.title}: ${e.state}`}</li>) : <li>No finished event is waiting for a recording.</li>}
        </ul>
      ) : null}
      <ul className="pt-list">
        {data.imports.map((item) => (
          <li key={item.id} className="pt-row">
            <span className="pt-grow">
              <strong>{item.title}</strong> <span className="pt-muted">{[STATES[item.state], when(new Date(item.at).toISOString())].join(' · ')}</span>
            </span>
            {item.state === 'done' || item.state === 'failed' ? (
              <button type="button" className="btn btn-ghost btn-sm" disabled={busy} onClick={() => forget(item.id)} aria-label={`Clear ${item.title} from this list`}>
                Clear
              </button>
            ) : null}
          </li>
        ))}
      </ul>
      <h3 className="pt-title pt-gap">Bring in a file by its address</h3>
      <p className="pt-muted">bunny.net downloads it directly, so a large file need not pass through your computer. Everyone can watch it once it arrives, as with an upload.</p>
      <form className="pt-form" onSubmit={bring}>
        <Field label="Title">
          <input className="input" required maxLength={150} value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} />
        </Field>
        <Field label="Address of the video file">
          <input className="input" type="url" required placeholder="https://…/recording.mp4" value={form.url} onChange={(e) => setForm({ ...form, url: e.target.value })} />
        </Field>
        <div>
          <button type="submit" className="btn btn-ghost btn-sm" disabled={busy}>
            Bring it in
          </button>
        </div>
      </form>
      <Status error={failed || error} />
    </>
  );
}
