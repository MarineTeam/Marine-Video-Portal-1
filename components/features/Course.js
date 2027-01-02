import { useCallback, useEffect, useState } from 'react';
import { useRouter } from 'next/router';
import Link from 'next/link';
import { fetchJson } from '../../lib/features/fetchJson';

function Quiz({ seriesId, guid, onPassed }) {
  const [questions, setQuestions] = useState(null);
  const [answers, setAnswers] = useState({});
  const [result, setResult] = useState(null);
  const [error, setError] = useState('');
  useEffect(() => {
    fetchJson(`/api/course?${new URLSearchParams({ series: seriesId, video: guid })}`)
      .then((data) => setQuestions(data.questions))
      .catch((err) => setError(err.message));
  }, [seriesId, guid]);
  if (!questions) return error ? <p className="pt-error">{error}</p> : <p className="pt-muted">Loading…</p>;
  const submit = async (event) => {
    event.preventDefault();
    setError('');
    try {
      const marked = await fetchJson('/api/course', {
        method: 'POST',
        body: { series: seriesId, video: guid, answers: questions.map((_, i) => answers[i]) },
      });
      setResult(marked);
      if (marked.passed) onPassed();
    } catch (err) {
      setError(err.message);
    }
  };
  return (
    <form className="pt-form" onSubmit={submit}>
      {questions.map((q, i) => (
        <fieldset key={i} className="pt-question">
          <legend translate="no">
            {i + 1}. {q.question}
          </legend>
          {q.options.map((option, j) => (
            <label key={j} className="pt-check">
              <input
                type="radio"
                name={`q${i}`}
                required
                checked={answers[i] === j}
                onChange={() => {
                  setAnswers({ ...answers, [i]: j });
                  setResult(null);
                }}
              />
              <span translate="no">{option}</span>
            </label>
          ))}
          {result?.wrong.includes(i) ? <p className="pt-error">Not quite</p> : null}
        </fieldset>
      ))}
      <div className="pt-row pt-gap">
        <button type="submit" className="btn btn-primary btn-sm">
          Check my answers
        </button>
        <span role="status">
          {result ? (
            <>
              {result.score} of {result.total} right
            </>
          ) : null}{' '}
          {result ? <strong>{result.passed ? 'Passed' : 'Have another go'}</strong> : null}
        </span>
      </div>
      {error ? <p className="pt-error">{error}</p> : null}
    </form>
  );
}

// The course around a series: its quizzes, and the certificate once every part
// is watched and every quiz passed. Nothing when the series is not a course.
export default function Course({ series }) {
  const router = useRouter();
  const [course, setCourse] = useState(null);
  const [open, setOpen] = useState(null);
  const [name, setName] = useState('');
  const [error, setError] = useState('');
  const load = useCallback(
    () =>
      fetchJson(`/api/course?series=${encodeURIComponent(series.id)}`)
        .then((data) => setCourse(data.course))
        .catch(() => {}),
    [series.id]
  );
  useEffect(() => {
    load();
  }, [load]);
  if (!course) return null;
  const titles = new Map(series.videos.map((v) => [v.guid, v.title]));
  const quizzes = course.parts.filter((part) => part.questions);
  const claim = async (event) => {
    event.preventDefault();
    setError('');
    try {
      const { certificate } = await fetchJson('/api/course', { method: 'POST', body: { series: series.id, name } });
      await router.push(`/certificate/${certificate.id}`);
    } catch (err) {
      setError(err.message);
    }
  };
  return (
    <section className="card pt-card" id="course">
      <h2 className="pt-title">Course</h2>
      <p className="pt-muted">Watch every part and pass each quiz to get a certificate.</p>
      <ul className="pt-list">
        {quizzes.map((part) => (
          <li key={part.guid}>
            <div className="pt-row">
              <span className="pt-grow" translate="no">
                {titles.get(part.guid)}
              </span>
              <span className="pt-muted">{part.passed ? '✓ Passed' : ''}</span>
              <button type="button" className="btn btn-ghost btn-sm" aria-expanded={open === part.guid} onClick={() => setOpen(open === part.guid ? null : part.guid)}>
                {open === part.guid ? 'Close the quiz' : 'Take the quiz'}
              </button>
            </div>
            {open === part.guid ? <Quiz seriesId={series.id} guid={part.guid} onPassed={load} /> : null}
          </li>
        ))}
      </ul>
      {course.certificate ? (
        <p>
          <Link href={`/certificate/${course.certificate.id}`} className="btn btn-primary btn-sm">
            See your certificate
          </Link>
        </p>
      ) : course.complete ? (
        <form className="pt-row" onSubmit={claim}>
          <label className="pt-field pt-grow">
            You have finished. What name should be on the certificate?
            <input className="input" required maxLength={80} autoComplete="name" value={name} onChange={(e) => setName(e.target.value)} />
          </label>
          <button type="submit" className="btn btn-primary btn-sm">
            Get the certificate
          </button>
        </form>
      ) : null}
      {error ? <p className="pt-error">{error}</p> : null}
    </section>
  );
}
