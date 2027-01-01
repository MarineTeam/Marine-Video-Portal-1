import Link from 'next/link';

// Passages heard in the recording, apart from the ones its notes cite: this
// list comes from a machine transcript and can be wrong. `hrefFor` is the
// portal's own link to a passage search.
export default function SpokenPassages({ labels = [], shown = [], hrefFor }) {
  const rest = labels.filter((label) => !shown.includes(label));
  if (!rest.length) return null;
  return (
    <details className="card pt-card pt-spoken">
      <summary>Passages mentioned in the recording ({rest.length})</summary>
      <div className="pt-row pt-gap">
        {rest.map((label) => (
          <Link key={label} href={hrefFor(label)} className="chip">
            {label}
          </Link>
        ))}
      </div>
    </details>
  );
}
