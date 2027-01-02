import { useCallback, useEffect, useRef, useState } from 'react';
import { fetchJson } from '../../lib/features/fetchJson';

const EVERY_MS = 6000;

// Asks for new messages every few seconds, and not at all while the page is
// hidden: each ask costs the portal a handful of Redis commands per viewer.
// Of an event, or of a group watching together.
export default function LiveChat({ eventId, groupId }) {
  const where = eventId ? 'event' : 'group';
  const id = eventId || groupId;
  const [messages, setMessages] = useState([]);
  const [draft, setDraft] = useState('');
  const [error, setError] = useState('');
  const box = useRef(null);
  const load = useCallback(
    () =>
      fetchJson(`/api/live-chat?${new URLSearchParams({ [where]: id })}`)
        .then((data) => setMessages(data.messages))
        .catch(() => {}),
    [where, id]
  );
  useEffect(() => {
    load();
    const timer = setInterval(() => {
      if (!document.hidden) load();
    }, EVERY_MS);
    return () => clearInterval(timer);
  }, [load]);
  const newest = messages[messages.length - 1]?.id;
  useEffect(() => {
    if (box.current) box.current.scrollTop = box.current.scrollHeight;
  }, [newest]);

  const act = async (work) => {
    setError('');
    try {
      await work();
      await load();
    } catch (err) {
      setError(err.message);
    }
  };
  const send = (event) => {
    event.preventDefault();
    act(async () => {
      await fetchJson('/api/live-chat', { method: 'POST', body: { [where]: id, text: draft } });
      setDraft('');
    });
  };
  return (
    <section aria-label="Chat">
      <h3 className="pt-title">Chat</h3>
      <ul ref={box} className="pt-chat" aria-live="polite" tabIndex={0}>
        {messages.map((m) => (
          <li key={m.id}>
            <strong translate="no">{m.name}</strong> <span className="pt-text">{m.text}</span>
            {m.canDelete ? (
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                onClick={() => act(() => fetchJson(`/api/live-chat?${new URLSearchParams({ [where]: id, id: m.id })}`, { method: 'DELETE' }))}
              >
                Delete
              </button>
            ) : null}
          </li>
        ))}
      </ul>
      <form className="pt-row" onSubmit={send}>
        <input className="input pt-grow" maxLength={300} aria-label="Message" placeholder="Say something" value={draft} onChange={(e) => setDraft(e.target.value)} />
        <button type="submit" className="btn btn-primary btn-sm" disabled={!draft.trim()}>
          Send
        </button>
      </form>
      {error ? <p className="pt-error">{error}</p> : null}
    </section>
  );
}
