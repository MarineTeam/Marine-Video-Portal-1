// The Tools tab's sections for searching by meaning, spoken translations and
// short clips.
import { useState } from 'react';
import { fetchJson } from '../../../lib/features/fetchJson';
import { clock, parseClock } from '../../../lib/features/util';
import { when } from '../when';
import { Field, Status, useAction, useLoaded, VideoSelect } from './shared';

export function Meaning() {
  const { data, error, reload } = useLoaded('/api/admin/meaning');
  const { busy, error: failed, run } = useAction();
  const [left, setLeft] = useState(null);
  if (!data) return <Status loading error={error} />;
  if (!data.on) return <p>This is not set up. The README says how: it needs a key from Voyage AI.</p>;
  const prepare = (again) =>
    run(async () => {
      if (again) await fetchJson('/api/admin/meaning', { method: 'POST', body: { again: true } });
      let step;
      do {
        step = await fetchJson('/api/admin/meaning', { method: 'POST', body: {} });
        setLeft(step.waiting);
      } while (step.waiting && step.done);
      await reload();
    });
  return (
    <div>
      <p className="pt-muted">
        After a search, people can look for videos about the same thing in other words, or another language. Every transcript is sent to Voyage AI
        once to prepare it, and so are the words of each search that uses this.
      </p>
      <p role="status">
        {busy && left !== null ? `${left} left…` : `${data.total - data.waiting} of ${data.total} transcribed videos are ready. New ones are added each day.`}
      </p>
      <div className="pt-row">
        <button type="button" className="btn btn-primary btn-sm" disabled={busy || !data.waiting} onClick={() => prepare(false)}>
          Prepare the rest now
        </button>
        <button type="button" className="btn btn-ghost btn-sm" disabled={busy} onClick={() => window.confirm('Start over? Every transcript is sent and charged for again.') && prepare(true)}>
          Start over
        </button>
      </div>
      <Status error={failed || error} />
    </div>
  );
}

function Job({ job, voices = false }) {
  if (!job) return <p className="pt-error">The workflow on GitHub that makes these has never asked for work. See the README.</p>;
  return (
    <p className="pt-muted">
      These are made by a workflow on GitHub every few hours. It last looked {when(new Date(job.at).toISOString())}.
      {voices && !job.voices ? ' It has no voice service set up, so nothing can be spoken yet: see the README.' : ''}
    </p>
  );
}

const VOICE_STATES = { wanted: 'waiting to be made', ready: 'ready for you to listen to', published: '✓ published', failed: 'did not work' };

export function Voices({ videos }) {
  const [video, setVideo] = useState('');
  return (
    <div>
      <p className="pt-muted">
        Has a translation you have published read aloud by a computer voice, in time with the video. The words are sent to Google. About an hour of
        speech is 50,000 letters; Google’s price list says what that costs.
      </p>
      <VideoSelect videos={videos} value={video} onChange={setVideo} />
      {video ? <VideoVoices key={video} video={video} /> : null}
    </div>
  );
}

function VideoVoices({ video }) {
  const url = `/api/admin/voices?video=${encodeURIComponent(video)}`;
  const { data, error, reload } = useLoaded(url);
  const { busy, error: failed, run } = useAction();
  if (!data) return <Status loading error={error} />;
  if (!data.ready) return <p>Storage for sound files is not set up. The README says how.</p>;
  const act = (method, body) =>
    run(async () => {
      await fetchJson(method === 'DELETE' ? `${url}&lang=${body.lang}` : '/api/admin/voices', { method, ...(method === 'POST' ? { body: { video, ...body } } : {}) });
      await reload();
    });
  return (
    <div>
      <Job job={data.job} voices />
      {data.languages.length ? null : <p>This video has no translation with a voice. Translate it first, under Captions and translation.</p>}
      <ul className="pt-list">
        {data.languages.map((l) => (
          <li key={l.lang}>
            <div className="pt-row">
              <strong className="pt-grow">{l.name}</strong>
              <span className="pt-muted">
                {[`${l.letters.toLocaleString('en')} letters`, VOICE_STATES[l.state], l.old ? 'the translation has changed since' : ''].filter(Boolean).join(' · ')}
              </span>
            </div>
            {l.url ? <audio className="pt-audio" controls preload="none" src={l.url} aria-label={`${l.name}, spoken`} /> : null}
            <div className="pt-row">
              {l.state === 'wanted' ? null : (
                <>
                  <button type="button" className="btn btn-ghost btn-sm" disabled={busy} onClick={() => act('POST', { lang: l.lang, ask: 'low' })}>
                    {l.state ? 'Make again, deeper voice' : 'Make, deeper voice'}
                  </button>
                  <button type="button" className="btn btn-ghost btn-sm" disabled={busy} onClick={() => act('POST', { lang: l.lang, ask: 'high' })}>
                    {l.state ? 'Make again, higher voice' : 'Make, higher voice'}
                  </button>
                </>
              )}
              {l.state === 'ready' ? (
                <button type="button" className="btn btn-primary btn-sm" disabled={busy} onClick={() => act('POST', { lang: l.lang, publish: true })}>
                  Publish
                </button>
              ) : null}
              {l.state === 'published' ? (
                <button type="button" className="btn btn-ghost btn-sm" disabled={busy} onClick={() => act('POST', { lang: l.lang, publish: false })}>
                  Withdraw
                </button>
              ) : null}
              {l.state ? (
                <button type="button" className="btn btn-ghost btn-sm" disabled={busy} onClick={() => act('DELETE', { lang: l.lang })}>
                  Delete
                </button>
              ) : null}
            </div>
          </li>
        ))}
      </ul>
      <Status error={failed || error} />
    </div>
  );
}

const CLIP_STATES = { wanted: 'waiting to be made', ready: 'watch it, then approve it', approved: '✓ approved', failed: 'did not work' };
const EMPTY = { title: '', start: '', end: '', fit: 'centre', captions: true };

export function Clips({ videos }) {
  const { data, error, reload } = useLoaded('/api/admin/clips');
  const { busy, error: failed, run } = useAction();
  const [video, setVideo] = useState('');
  const [ideas, setIdeas] = useState(null);
  const [form, setForm] = useState(EMPTY);
  if (!data) return <Status loading error={error} />;
  const post = (body) => fetchJson('/api/admin/clips', { method: 'POST', body });
  const suggest = () =>
    run(async () => {
      setIdeas(null);
      setIdeas((await post({ video, suggest: true })).ideas);
    });
  const ask = (event) => {
    event.preventDefault();
    run(async () => {
      await post({ ...form, video, start: parseClock(form.start) ?? -1, end: parseClock(form.end) ?? -1 });
      setForm(EMPTY);
      await reload();
    });
  };
  const change = (patch) => setForm({ ...form, ...patch });
  return (
    <div>
      <p className="pt-muted">
        Upright clips of up to three minutes, with the words written on them, to post elsewhere. A clip leaves the portal: once it is posted, anyone
        can watch and share it. Check that whoever is in it is happy with that.
      </p>
      {data.ready ? <Job job={data.job} /> : <p className="pt-error">Storage for files is not set up. The README says how.</p>}
      <VideoSelect
        videos={videos}
        value={video}
        onChange={(v) => {
          setVideo(v);
          setIdeas(null);
        }}
      />
      {video ? (
        <>
          {data.ai ? (
            <button type="button" className="btn btn-ghost btn-sm" disabled={busy} onClick={suggest}>
              {busy ? 'Working…' : 'Suggest moments'}
            </button>
          ) : null}
          {ideas ? (
            <ul className="pt-list">
              {ideas.length ? null : <li>Nothing stood out. Choose a moment yourself.</li>}
              {ideas.map((idea) => (
                <li key={idea.start} className="pt-row">
                  <span className="pt-grow">
                    <strong>{idea.title}</strong> <span className="pt-muted">{`${clock(idea.start)} to ${clock(idea.end)}. ${idea.why}`}</span>
                  </span>
                  <a className="pt-link" href={idea.url} target="_blank" rel="noreferrer">
                    Watch
                  </a>
                  <button type="button" className="btn btn-ghost btn-sm" onClick={() => change({ title: idea.title, start: clock(idea.start), end: clock(Math.ceil(idea.end)) })}>
                    Use
                  </button>
                </li>
              ))}
            </ul>
          ) : null}
          <form className="pt-form" onSubmit={ask}>
            <Field label="Name">
              <input className="input" required maxLength={100} value={form.title} onChange={(e) => change({ title: e.target.value })} />
            </Field>
            <Field label="From">
              <input className="input" required placeholder="12:10" value={form.start} onChange={(e) => change({ start: e.target.value })} />
            </Field>
            <Field label="To">
              <input className="input" required placeholder="12:55" value={form.end} onChange={(e) => change({ end: e.target.value })} />
            </Field>
            <Field label="Picture">
              <select className="input" value={form.fit} onChange={(e) => change({ fit: e.target.value })}>
                <option value="centre">Fill the screen from the middle</option>
                <option value="left">Fill the screen from the left</option>
                <option value="right">Fill the screen from the right</option>
                <option value="whole">Keep the whole picture, blurred above and below</option>
              </select>
            </Field>
            <label className="pt-check">
              <input type="checkbox" checked={form.captions} onChange={(e) => change({ captions: e.target.checked })} />
              <span>Write the words on it</span>
            </label>
            <div>
              <button type="submit" className="btn btn-primary btn-sm" disabled={busy || !data.ready}>
                Make this clip
              </button>
            </div>
          </form>
        </>
      ) : null}
      <Status error={failed || error} />
      <ul className="pt-list">
        {data.clips.map((clip) => (
          <li key={clip.id}>
            <div className="pt-row">
              <span className="pt-grow">
                <strong>{clip.title}</strong> <span className="pt-muted">{`${clip.video}, ${clock(clip.start)} to ${clock(clip.end)} · ${CLIP_STATES[clip.state]}`}</span>
              </span>
              {clip.state === 'ready' ? (
                <button
                  type="button"
                  className="btn btn-primary btn-sm"
                  disabled={busy}
                  onClick={() => run(async () => {
                    await post({ id: clip.id, approve: true });
                    await reload();
                  })}
                >
                  Approve
                </button>
              ) : null}
              {clip.state === 'approved' ? (
                <a className="btn btn-primary btn-sm" href={clip.url} target="_blank" rel="noreferrer">
                  Open to save
                </a>
              ) : null}
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                disabled={busy}
                aria-label={`Delete the clip ${clip.title}`}
                onClick={() => window.confirm('Delete this clip?') && run(async () => {
                  await fetchJson(`/api/admin/clips?id=${encodeURIComponent(clip.id)}`, { method: 'DELETE' });
                  await reload();
                })}
              >
                Delete
              </button>
            </div>
            {clip.url ? <video className="pt-clip" controls preload="none" src={clip.url} aria-label={clip.title} /> : null}
          </li>
        ))}
      </ul>
    </div>
  );
}
