import { useCallback, useEffect, useState } from 'react';
import { fetchJson } from '../../lib/features/fetchJson';

// Questions people send in and vote on, and polls. Asks again every few seconds
// while the event is on and the page is in view; once a minute before it.
export default function LiveAsk({ eventId, on }) {
  const [data, setData] = useState(null);
  const [draft, setDraft] = useState('');
  const [unnamed, setUnnamed] = useState(false);
  const [error, setError] = useState('');
  const load = useCallback(
    () =>
      fetchJson(`/api/live-ask?event=${encodeURIComponent(eventId)}`)
        .then(setData)
        .catch(() => {}),
    [eventId]
  );
  useEffect(() => {
    load();
    const timer = setInterval(
      () => {
        if (!document.hidden) load();
      },
      on ? 8000 : 60000
    );
    return () => clearInterval(timer);
  }, [load, on]);
  const act = async (work) => {
    setError('');
    try {
      await work();
      await load();
    } catch (err) {
      setError(err.message);
    }
  };
  const send = (body) => act(() => fetchJson('/api/live-ask', { method: 'POST', body: { event: eventId, ...body } }));
  const drop = (what) => act(() => fetchJson(`/api/live-ask?${new URLSearchParams({ event: eventId, ...what })}`, { method: 'DELETE' }));
  const ask = (event) => {
    event.preventDefault();
    act(async () => {
      await fetchJson('/api/live-ask', { method: 'POST', body: { event: eventId, text: draft, unnamed } });
      setDraft('');
    });
  };
  if (!data) return null;
  const host = data.host;
  return (
    <section aria-label="Questions">
      {data.polls.map((p) => (
        <Poll key={p.id} poll={p} host={host} send={send} drop={drop} />
      ))}
      {host ? <NewPoll act={act} eventId={eventId} /> : null}
      <h3 className="pt-title">Questions</h3>
      <ul className="pt-list">
        {data.questions.map((q) => (
          <li key={q.id} className="pt-row">
            <button
              type="button"
              className={`btn btn-sm ${q.voted ? 'btn-primary' : 'btn-ghost'}`}
              aria-pressed={q.voted}
              aria-label="I would like this answered"
              disabled={q.state !== 'open'}
              onClick={() => send({ question: q.id, vote: !q.voted })}
            >
              ▲ {q.votes}
            </button>
            <span className="pt-grow">
              <span className="pt-text">{q.text}</span>{' '}
              <span className="pt-muted">
                <span translate="no">{q.name}</span> {q.state === 'answered' ? <span>✓ Answered</span> : q.state === 'hidden' ? <span>Hidden</span> : null}
              </span>
            </span>
            {host ? (
              <>
                <button type="button" className="btn btn-ghost btn-sm" onClick={() => send({ question: q.id, state: q.state === 'answered' ? 'open' : 'answered' })}>
                  {q.state === 'answered' ? 'Not answered' : 'Answered'}
                </button>
                <button type="button" className="btn btn-ghost btn-sm" onClick={() => send({ question: q.id, state: q.state === 'hidden' ? 'open' : 'hidden' })}>
                  {q.state === 'hidden' ? 'Show' : 'Hide'}
                </button>
              </>
            ) : null}
            {q.mine || host ? (
              <button type="button" className="btn btn-ghost btn-sm" onClick={() => drop({ question: q.id })}>
                Delete
              </button>
            ) : null}
          </li>
        ))}
      </ul>
      <form onSubmit={ask}>
        <div className="pt-row">
          <input className="input pt-grow" maxLength={400} aria-label="Your question" placeholder="Ask a question" value={draft} onChange={(e) => setDraft(e.target.value)} />
          <button type="submit" className="btn btn-primary btn-sm" disabled={!draft.trim()}>
            Ask
          </button>
        </div>
        <label className="pt-check pt-gap">
          <input type="checkbox" checked={unnamed} onChange={(e) => setUnnamed(e.target.checked)} />
          <span>Leave my name off</span>
        </label>
      </form>
      {error ? <p className="pt-error">{error}</p> : null}
    </section>
  );
}

function Poll({ poll, host, send, drop }) {
  const total = (poll.counts || []).reduce((sum, n) => sum + n, 0);
  const open = poll.open && poll.answered === null;
  return (
    <div className="card pt-card pt-gap">
      <h3 className="pt-title" translate="no">
        {poll.question}
      </h3>
      <ul className="pt-list">
        {poll.options.map((option, i) => (
          <li key={option}>
            <div className="pt-row">
              {open ? (
                <button type="button" className="btn btn-ghost btn-sm" translate="no" onClick={() => send({ poll: poll.id, option: i })}>
                  {option}
                </button>
              ) : (
                <span className="pt-grow" translate="no">
                  {option}
                  {poll.answered === i ? ' ✓' : ''}
                </span>
              )}
              {poll.counts ? (
                <span className="pt-muted" translate="no">
                  {poll.counts[i]} · {total ? Math.round((poll.counts[i] / total) * 100) : 0}%
                </span>
              ) : null}
            </div>
            {poll.counts ? (
              <div className="pt-bar" aria-hidden="true">
                <span style={{ width: `${total ? (poll.counts[i] / total) * 100 : 0}%` }} />
              </div>
            ) : null}
          </li>
        ))}
      </ul>
      {poll.open ? null : <p className="pt-muted">This poll has closed.</p>}
      {host ? (
        <div className="pt-row">
          <button type="button" className="btn btn-ghost btn-sm" onClick={() => send({ poll: poll.id, open: !poll.open })}>
            {poll.open ? 'Close the poll' : 'Open it again'}
          </button>
          <button type="button" className="btn btn-ghost btn-sm" onClick={() => drop({ poll: poll.id })}>
            Delete
          </button>
        </div>
      ) : null}
    </div>
  );
}

function NewPoll({ act, eventId }) {
  const [question, setQuestion] = useState('');
  const [options, setOptions] = useState('');
  const start = (event) => {
    event.preventDefault();
    act(async () => {
      await fetchJson('/api/live-ask', { method: 'POST', body: { event: eventId, newPoll: { question, options: options.split('\n') } } });
      setQuestion('');
      setOptions('');
    });
  };
  return (
    <details className="pt-gap">
      <summary>Start a poll</summary>
      <form onSubmit={start}>
        <label className="pt-field">
          Question
          <input className="input" maxLength={200} value={question} onChange={(e) => setQuestion(e.target.value)} />
        </label>
        <label className="pt-field">
          Answers, one to a line
          <textarea className="input pt-textarea" rows={3} value={options} onChange={(e) => setOptions(e.target.value)} />
        </label>
        <button type="submit" className="btn btn-primary btn-sm" disabled={!question.trim() || !options.trim()}>
          Start
        </button>
      </form>
    </details>
  );
}
