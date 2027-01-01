// The other services a portal calls over fetch — bunny.net for videos and
// Resend for email — answered from memory. Anything else goes through, which in
// these tests is only the local Redis stand-in.
export function fakeOutside({ videos }) {
  const real = globalThis.fetch;
  const outside = { videos, sent: [], mailFails: false };
  const json = (body, status = 200) =>
    new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
  globalThis.fetch = async (input, init = {}) => {
    const url = new URL(typeof input === 'string' ? input : input.url || input.href);
    if (url.hostname === 'api.resend.com') {
      if (outside.mailFails) return json({ message: 'no' }, 500);
      outside.sent.push(JSON.parse(init.body));
      return json({ id: 'x' });
    }
    if (url.hostname !== 'video.bunnycdn.com') return real(input, init);
    const [, , , kind, guid] = url.pathname.split('/');
    if (kind === 'collections') return json({ items: [], totalItems: 0 });
    if (kind !== 'videos') return json({});
    if (guid) {
      const video = outside.videos.find((v) => v.guid === guid);
      return video ? json(video) : json({ message: 'Not found' }, 404);
    }
    const search = (url.searchParams.get('search') || '').toLowerCase();
    const items = outside.videos.filter((v) => v.title.toLowerCase().includes(search));
    const page = Number(url.searchParams.get('page') || 1);
    return json({ items: page === 1 ? items : [], totalItems: items.length, currentPage: page, itemsPerPage: 100 });
  };
  outside.restore = () => {
    globalThis.fetch = real;
  };
  return outside;
}
