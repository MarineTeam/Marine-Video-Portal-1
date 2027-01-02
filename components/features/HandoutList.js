// Files, links and questions that go with a video or series.
export default function HandoutList({ handouts }) {
  if (!handouts?.length) return null;
  const href = (h) =>
    `/api/handouts?${new URLSearchParams({ [h.target.startsWith('v:') ? 'video' : 'series']: h.target.slice(2), id: h.id })}`;
  return (
    <section className="card pt-card">
      <h2 className="pt-title">Handouts</h2>
      <ul className="pt-list">
        {handouts.map((h) => (
          <li key={h.id}>
            {h.kind === 'questions' ? (
              <details>
                <summary translate="no">{h.title}</summary>
                <p className="pt-text">{h.text}</p>
              </details>
            ) : (
              <span className="pt-row">
                <a
                  className="pt-link pt-grow"
                  translate="no"
                  href={h.kind === 'link' ? h.url : href(h)}
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  {h.title}
                </a>
                <span className="pt-muted" translate="no">
                  {h.kind === 'link' ? new URL(h.url).hostname : `${h.name.split('.').pop().toUpperCase()} ${Math.max(0.1, h.size / 1048576).toFixed(1)} MB`}
                </span>
              </span>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}
