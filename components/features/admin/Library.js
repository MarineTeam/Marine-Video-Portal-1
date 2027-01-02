// The Tools tab's sections about what goes with a video: speakers and topics,
// handouts, quizzes, summaries.
import { useState } from 'react';
import { fetchJson } from '../../../lib/features/fetchJson';
import { PART_BYTES } from '../../../lib/features/handoutRules';
import { Field, Status, useAction, useLoaded, VideoSelect } from './shared';

const names = (text) => text.split(',').map((name) => name.trim()).filter(Boolean);

export function Tags({ videos }) {
  const { data, error, reload } = useLoaded('/api/admin/tags');
  const { busy, error: failed, run } = useAction();
  const [filter, setFilter] = useState('');
  const [untagged, setUntagged] = useState(false);
  const [chosen, setChosen] = useState([]);
  const [speakers, setSpeakers] = useState('');
  const [topics, setTopics] = useState('');
  const [message, setMessage] = useState('');
  if (!data) return <Status loading error={error} />;
  const tagsOf = (v) => data.tags[v.guid] || { speakers: [], topics: [] };
  const matches = videos
    .filter((v) => v.title.toLowerCase().includes(filter.trim().toLowerCase()))
    .filter((v) => !untagged || !(tagsOf(v).speakers.length || tagsOf(v).topics.length));
  const shown = matches.slice(0, 200);
  const send = (body, done) =>
    run(async () => {
      const result = await fetchJson('/api/admin/tags', { method: 'POST', body });
      setMessage(done(result));
      await reload();
    });
  const change = (side) =>
    send({ videoIds: chosen, [side]: { speakers: names(speakers), topics: names(topics) } }, ({ changed }) => {
      setChosen([]);
      return `Changed ${changed} ${changed === 1 ? 'video' : 'videos'}.`;
    });
  const rename = (kind, from) => {
    const to = window.prompt(`Rename "${from}" on every video. Using a name that already exists joins the two.`, from);
    if (to && to.trim() !== from) send({ rename: { kind, from, to } }, ({ changed }) => `Changed ${changed} videos.`);
  };
  const describe = (s) => {
    const bio = window.prompt(`A few words about ${s.name}, shown on their page`, s.bio);
    if (bio !== null) send({ speaker: { name: s.name, bio } }, () => 'Saved.');
  };
  return (
    <>
      <p className="pt-muted">Viewers can browse by these, and each speaker has a page. Choose videos, then what to add or take off.</p>
      <div className="pt-row">
        <Field label="Show videos containing">
          <input className="input" value={filter} onChange={(e) => setFilter(e.target.value)} />
        </Field>
        <label className="pt-row">
          <input type="checkbox" checked={untagged} onChange={(e) => setUntagged(e.target.checked)} /> Only untagged
        </label>
        <button type="button" className="btn btn-ghost btn-sm" onClick={() => setChosen(chosen.length ? [] : shown.map((v) => v.guid))}>
          {chosen.length ? `Clear ${chosen.length} chosen` : `Choose these ${shown.length}`}
        </button>
      </div>
      <div className="pt-pick" role="group" aria-label="Videos">
        {shown.map((v) => (
          <label key={v.guid}>
            <input
              type="checkbox"
              checked={chosen.includes(v.guid)}
              onChange={(e) => setChosen(e.target.checked ? [...chosen, v.guid] : chosen.filter((id) => id !== v.guid))}
            />
            <span>
              {v.title} <span className="pt-muted">{[...tagsOf(v).speakers, ...tagsOf(v).topics].join(', ')}</span>
            </span>
          </label>
        ))}
      </div>
      {matches.length > shown.length ? <p className="pt-muted">The first {shown.length} of {matches.length}.</p> : null}
      <div className="pt-row">
        <Field label="Speakers, with commas between">
          <input className="input" list="pt-speakers" value={speakers} onChange={(e) => setSpeakers(e.target.value)} />
        </Field>
        <Field label="Topics, with commas between">
          <input className="input" list="pt-topics" value={topics} onChange={(e) => setTopics(e.target.value)} />
        </Field>
        <button type="button" className="btn btn-primary btn-sm" disabled={busy || !chosen.length} onClick={() => change('add')}>
          Add to {chosen.length}
        </button>
        <button type="button" className="btn btn-ghost btn-sm" disabled={busy || !chosen.length} onClick={() => change('remove')}>
          Take off {chosen.length}
        </button>
      </div>
      <datalist id="pt-speakers">{data.speakers.map((s) => <option key={s.name} value={s.name} />)}</datalist>
      <datalist id="pt-topics">{data.topics.map((t) => <option key={t.name} value={t.name} />)}</datalist>
      <p role="status">{message}</p>
      <Status error={error || failed} />
      {[
        ['speakers', 'Speakers'],
        ['topics', 'Topics'],
      ].map(([kind, title]) => (
        <section key={kind}>
          <h3 className="pt-title">{title}</h3>
          <ul className="pt-list">
            {data[kind].map((item) => (
              <li key={item.name} className="pt-row">
                <span className="pt-grow">
                  {item.name} <span className="pt-muted">{item.count}</span>
                </span>
                {kind === 'speakers' ? (
                  <button type="button" className="btn btn-ghost btn-sm" disabled={busy} onClick={() => describe(item)}>
                    {item.bio ? 'Edit description' : 'Describe'}
                  </button>
                ) : null}
                <button type="button" className="btn btn-ghost btn-sm" disabled={busy} onClick={() => rename(kind, item.name)}>
                  Rename
                </button>
              </li>
            ))}
          </ul>
        </section>
      ))}
    </>
  );
}

export function Handouts({ videos, sections }) {
  const [target, setTarget] = useState('');
  return (
    <>
      <p className="pt-muted">
        Files, links and discussion questions, shown under the player to people who can watch the video. Something attached
        to a series shows on all of its videos.
      </p>
      <VideoSelect videos={videos} value={target.startsWith('video=') ? target.slice(6) : ''} onChange={(v) => setTarget(v && `video=${v}`)} />
      {sections.includes('series') ? <SeriesSelect value={target.startsWith('series=') ? target.slice(7) : ''} onChange={(s) => setTarget(s && `series=${s}`)} /> : null}
      {target ? <HandoutEditor key={target} target={target} /> : null}
    </>
  );
}

function SeriesSelect({ value, onChange }) {
  const { data } = useLoaded('/api/admin/series');
  return (
    <Field label="Or a series">
      <select className="input" value={value} onChange={(e) => onChange(e.target.value)}>
        <option value="">Choose a series…</option>
        {(data?.series || []).map((s) => (
          <option key={s.id} value={s.id}>
            {s.title}
          </option>
        ))}
      </select>
    </Field>
  );
}

const BLANK = { kind: 'link', title: '', url: '', text: '' };

function HandoutEditor({ target }) {
  const { data, error, reload } = useLoaded(`/api/admin/handouts?${target}`);
  const { busy, error: failed, run } = useAction();
  const [form, setForm] = useState(BLANK);
  const [file, setFile] = useState(null);
  const [progress, setProgress] = useState('');
  if (!data) return <Status loading error={error} />;
  const set = (patch) => setForm((f) => ({ ...f, ...patch }));
  const where = Object.fromEntries(new URLSearchParams(target));
  const add = (event) => {
    event.preventDefault();
    run(async () => {
      const isFile = form.kind === 'file';
      const { handout } = await fetchJson('/api/admin/handouts', {
        method: 'POST',
        body: { ...where, ...form, ...(isFile ? { name: file.name, size: file.size } : {}) },
      });
      try {
        for (let part = 0; isFile && part < handout.parts; part += 1) {
          setProgress(`Uploading… ${Math.round((part / handout.parts) * 100)}%`);
          const res = await fetch(`/api/admin/handout-part?${target}&${new URLSearchParams({ id: handout.id, part })}`, {
            method: 'PUT',
            headers: { 'Content-Type': 'application/octet-stream' },
            body: file.slice(part * PART_BYTES, (part + 1) * PART_BYTES),
          });
          if (!res.ok) throw new Error((await res.json().catch(() => null))?.error || 'The upload stopped. Try again.');
        }
      } catch (err) {
        // Half a file is no use to anyone.
        await fetchJson(`/api/admin/handouts?${target}&id=${handout.id}`, { method: 'DELETE' }).catch(() => {});
        throw err;
      } finally {
        setProgress('');
      }
      setForm({ ...BLANK, kind: form.kind });
      setFile(null);
      await reload();
    });
  };
  const remove = (h) => {
    if (!window.confirm(`Delete "${h.title}"? This cannot be undone.`)) return;
    run(async () => {
      await fetchJson(`/api/admin/handouts?${target}&id=${h.id}`, { method: 'DELETE' });
      await reload();
    });
  };
  const kinds = [['link', 'A link'], ['questions', 'Discussion questions'], ...(data.storage ? [['file', 'A file']] : [])];
  return (
    <div>
      <ul className="pt-list">
        {data.handouts.map((h) => (
          <li key={h.id} className="pt-row">
            <span className="pt-grow">
              {h.title} <span className="pt-muted">{h.ready ? h.name || h.url || 'questions' : 'did not finish uploading'}</span>
            </span>
            <button type="button" className="btn btn-ghost btn-sm" disabled={busy} onClick={() => remove(h)} aria-label={`Delete ${h.title}`}>
              Delete
            </button>
          </li>
        ))}
      </ul>
      <form className="pt-form" onSubmit={add}>
        <Field label="Add">
          <select className="input" value={form.kind} onChange={(e) => set({ kind: e.target.value })}>
            {kinds.map(([kind, label]) => (
              <option key={kind} value={kind}>
                {label}
              </option>
            ))}
          </select>
        </Field>
        {data.storage ? null : <p className="pt-muted">To upload files, set up file storage (see the README).</p>}
        <Field label="Title">
          <input className="input" required maxLength={120} value={form.title} onChange={(e) => set({ title: e.target.value })} />
        </Field>
        {form.kind === 'link' ? (
          <Field label="Address">
            <input className="input" type="url" required placeholder="https://…" value={form.url} onChange={(e) => set({ url: e.target.value })} />
          </Field>
        ) : null}
        {form.kind === 'questions' ? (
          <Field label="Questions">
            <textarea className="input" rows={6} required maxLength={5000} value={form.text} onChange={(e) => set({ text: e.target.value })} />
          </Field>
        ) : null}
        {form.kind === 'file' ? (
          <Field label="File (PDF, Word, PowerPoint, Excel, picture or text; up to 25 MB)">
            <input
              className="input"
              type="file"
              required
              accept=".pdf,.docx,.pptx,.xlsx,.png,.jpg,.jpeg,.txt"
              onChange={(e) => setFile(e.target.files?.[0] || null)}
            />
          </Field>
        ) : null}
        <div className="pt-row">
          <button type="submit" className="btn btn-primary btn-sm" disabled={busy || (form.kind === 'file' && !file)}>
            Add
          </button>
          <span role="status">{progress}</span>
        </div>
      </form>
      <Status error={error || failed} />
    </div>
  );
}

export function Courses({ videos }) {
  const { data, error, reload } = useLoaded('/api/admin/courses');
  const [id, setId] = useState('');
  if (!data) return <Status loading error={error} />;
  const series = data.series.find((s) => s.id === id);
  return (
    <>
      <p className="pt-muted">
        Add a quiz to any part of a series and it becomes a course, with a certificate for whoever watches every part and
        passes every quiz. Treat it as encouragement: it cannot prove who watched or answered.
      </p>
      <Field label="Series">
        <select className="input" value={id} onChange={(e) => setId(e.target.value)}>
          <option value="">Choose a series…</option>
          {data.series.map((s) => (
            <option key={s.id} value={s.id}>
              {s.title}
              {s.course ? ' (a course)' : ''}
            </option>
          ))}
        </select>
      </Field>
      {series ? <CourseEditor key={id} series={series} videos={videos} canReport={data.canReport} reload={reload} /> : null}
    </>
  );
}

function CourseEditor({ series, videos, canReport, reload }) {
  const titles = new Map(videos.map((v) => [v.guid, v.title]));
  const [passMark, setPassMark] = useState(series.course?.passMark || 70);
  const [quizzes, setQuizzes] = useState(series.course?.quizzes || {});
  const [message, setMessage] = useState('');
  const [report, setReport] = useState(false);
  const { busy, error, run } = useAction();
  const change = (guid, questions) => {
    setMessage('');
    setQuizzes((all) => ({ ...all, [guid]: questions }));
  };
  const save = (event) => {
    event.preventDefault();
    run(async () => {
      await fetchJson('/api/admin/courses', { method: 'POST', body: { series: series.id, passMark: Number(passMark), quizzes } });
      setMessage('Saved.');
      await reload();
    });
  };
  const stop = () => {
    if (!window.confirm('Delete the quizzes and make this an ordinary series again? Certificates already given stay.')) return;
    run(async () => {
      await fetchJson(`/api/admin/courses?series=${series.id}`, { method: 'DELETE' });
      setQuizzes({});
      await reload();
    });
  };
  return (
    <form className="pt-form" onSubmit={save}>
      <Field label="To pass a quiz, percent right">
        <input className="input pt-time" type="number" min={1} max={100} required value={passMark} onChange={(e) => setPassMark(e.target.value)} />
      </Field>
      {series.videoIds.map((guid) => (
        <details key={guid}>
          <summary>
            {titles.get(guid) || 'A video that is no longer available'}{' '}
            <span className="pt-muted">{quizzes[guid]?.length ? `${quizzes[guid].length} question${quizzes[guid].length === 1 ? '' : 's'}` : 'no quiz'}</span>
          </summary>
          <QuizEditor name={guid} questions={quizzes[guid] || []} onChange={(questions) => change(guid, questions)} />
        </details>
      ))}
      <div className="pt-row pt-gap">
        <button type="submit" className="btn btn-primary btn-sm" disabled={busy}>
          Save
        </button>
        {series.course ? (
          <button type="button" className="btn btn-ghost btn-sm" disabled={busy} onClick={stop}>
            Stop being a course
          </button>
        ) : null}
        {series.course && canReport ? (
          <button type="button" className="btn btn-ghost btn-sm" aria-expanded={report} onClick={() => setReport(!report)}>
            {report ? 'Hide progress' : 'Who has taken it?'}
          </button>
        ) : null}
        <span role="status">{message}</span>
      </div>
      <Status error={error} />
      {report ? <CourseReport id={series.id} /> : null}
    </form>
  );
}

function QuizEditor({ name, questions, onChange }) {
  const set = (i, patch) => onChange(questions.map((q, n) => (n === i ? { ...q, ...patch } : q)));
  return (
    <div>
      {questions.map((q, i) => (
        <fieldset key={i} className="pt-question">
          <Field label={`Question ${i + 1}`}>
            <input className="input" maxLength={300} value={q.question} onChange={(e) => set(i, { question: e.target.value })} />
          </Field>
          <p className="pt-muted">Mark the right answer.</p>
          {q.options.map((option, j) => (
            <div key={j} className="pt-row">
              <input type="radio" name={`${name}-${i}`} aria-label={`Answer ${j + 1} is right`} checked={q.answer === j} onChange={() => set(i, { answer: j })} />
              <input
                className="input pt-grow"
                aria-label={`Answer ${j + 1}`}
                maxLength={200}
                value={option}
                onChange={(e) => set(i, { options: q.options.map((o, n) => (n === j ? e.target.value : o)) })}
              />
            </div>
          ))}
          <div className="pt-row pt-gap">
            {q.options.length < 6 ? (
              <button type="button" className="btn btn-ghost btn-sm" onClick={() => set(i, { options: [...q.options, ''] })}>
                Another answer
              </button>
            ) : null}
            {q.options.length > 2 ? (
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                onClick={() => set(i, { options: q.options.slice(0, -1), answer: Math.min(q.answer, q.options.length - 2) })}
              >
                One fewer
              </button>
            ) : null}
            <button type="button" className="btn btn-ghost btn-sm" onClick={() => onChange(questions.filter((_, n) => n !== i))}>
              Delete this question
            </button>
          </div>
        </fieldset>
      ))}
      <button type="button" className="btn btn-ghost btn-sm" onClick={() => onChange([...questions, { question: '', options: ['', ''], answer: 0 }])}>
        Add a question
      </button>
    </div>
  );
}

function CourseReport({ id }) {
  const { data, error } = useLoaded(`/api/admin/courses?report=${encodeURIComponent(id)}`);
  if (!data) return <Status loading error={error} />;
  if (!data.people.length) return <p className="pt-muted">Nobody has taken a quiz yet.</p>;
  return (
    <div className="pt-scroll">
      <table className="pt-table">
        <thead>
          <tr>
            <th>Person</th>
            <th>Quizzes passed</th>
            <th>Certificate</th>
          </tr>
        </thead>
        <tbody>
          {data.people.map((p) => (
            <tr key={p.email}>
              <td>{p.email}</td>
              <td>
                {p.passed} of {data.quizzes}
              </td>
              <td>{p.certificateAt ? p.certificateAt.slice(0, 10) : ''}</td>
            </tr>
          ))}
        </tbody>
      </table>
      {data.left ? <p className="pt-muted">{data.left} more people were not looked at.</p> : null}
    </div>
  );
}

export function Summaries({ videos }) {
  const [video, setVideo] = useState('');
  return (
    <>
      <p className="pt-muted">A few paragraphs under the player saying what a video covers.</p>
      <VideoSelect videos={videos} value={video} onChange={setVideo} />
      {video ? <SummaryEditor key={video} video={video} /> : null}
    </>
  );
}

function SummaryEditor({ video }) {
  const { data, error } = useLoaded(`/api/admin/summary?video=${encodeURIComponent(video)}`);
  const { busy, error: failed, run } = useAction();
  const [text, setText] = useState(null);
  const [message, setMessage] = useState('');
  if (!data) return <Status loading error={error} />;
  const value = text ?? data.text;
  const send = (body) => fetchJson('/api/admin/summary', { method: 'POST', body: { video, ...body } });
  const draft = () => {
    if (value.trim() && !window.confirm('Replace what is written here with a new draft?')) return;
    run(async () => {
      setMessage('Writing a draft…');
      try {
        setText((await send({ draft: true })).text);
        setMessage('A draft. Check it against the video; viewers see nothing until you save.');
      } catch (err) {
        setMessage('');
        throw err;
      }
    });
  };
  const save = () =>
    run(async () => {
      setText((await send({ text: value })).text);
      setMessage(value.trim() ? 'Saved. Viewers can see it now.' : 'Removed.');
    });
  return (
    <div>
      <Field label="Summary">
        <textarea className="input" rows={10} maxLength={3000} value={value} onChange={(e) => setText(e.target.value)} />
      </Field>
      <div className="pt-row">
        <button type="button" className="btn btn-primary btn-sm" disabled={busy} onClick={save}>
          Save
        </button>
        {data.ai ? (
          <button type="button" className="btn btn-ghost btn-sm" disabled={busy} onClick={draft}>
            Draft one from the transcript
          </button>
        ) : null}
        <span role="status">{message}</span>
      </div>
      {data.ai ? <p className="pt-muted">Drafting sends this video’s transcript to Anthropic’s AI, and costs a little each time.</p> : null}
      <Status error={failed} />
    </div>
  );
}
