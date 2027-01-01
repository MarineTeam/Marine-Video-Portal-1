// '2027-01-08T18:00:00Z' -> 'Fri, 8 Jan, 18:00', in the reader's own time zone.
// Call it only for data fetched in the browser: the server's zone is not theirs.
export function when(iso) {
  const at = new Date(iso);
  if (Number.isNaN(at.getTime())) return '';
  return at.toLocaleString(undefined, {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    hour: 'numeric',
    minute: '2-digit',
  });
}
