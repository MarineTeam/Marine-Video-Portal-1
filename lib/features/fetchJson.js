// fetch for the feature components: the answer's JSON, or an Error carrying the
// message the server gave. Browser only.
export async function fetchJson(url, { method = 'GET', body } = {}) {
  const res = await fetch(url, {
    method,
    ...(body ? { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) } : {}),
  });
  const data = await res.json().catch(() => null);
  if (!res.ok || !data) throw new Error(data?.error || 'Something went wrong — try again');
  return data;
}
