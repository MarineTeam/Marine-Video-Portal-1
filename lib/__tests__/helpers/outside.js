// The other services a portal calls over fetch — bunny.net for videos and
// files, Resend for email, Anthropic for answers — answered from memory. Anything else goes through, which in
// these tests is only the local Redis stand-in.
// One portal's lib/bunny.js keeps hold of the fetch it first saw, so the one put
// in place never changes: it answers for whichever test is running.
let running = null;
const standIn = (input, init) => running(input, init);

export function fakeOutside({ videos }) {
  const real = globalThis.fetch;
  const outside = { videos, sent: [], mailFails: false, files: new Map(), asked: [], answers: [], captions: [], fetched: [], hosts: {} };
  const json = (body, status = 200) =>
    new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
  running = async (input, init = {}) => {
    const url = new URL(typeof input === 'string' ? input : input.url || input.href);
    if (url.hostname === 'api.resend.com') {
      if (outside.mailFails) return json({ message: 'no' }, 500);
      outside.sent.push(JSON.parse(init.body));
      return json({ id: 'x' });
    }
    // Anyone else a test wants to stand in for: host -> (url, init) => body.
    if (outside.hosts[url.hostname]) {
      const answer = await outside.hosts[url.hostname](url, init);
      return answer instanceof Response ? answer : json(answer);
    }
    if (url.hostname === 'api.anthropic.com') {
      outside.asked.push(JSON.parse(init.body));
      const answer = outside.answers.shift();
      if (!answer) return json({ error: { message: 'nothing queued' } }, 500);
      return json(answer.stop_reason ? answer : { stop_reason: 'end_turn', content: [{ type: 'text', text: JSON.stringify(answer) }] });
    }
    if (url.hostname === 'storage.bunnycdn.com') {
      const { files } = outside;
      const method = init.method || 'GET';
      if (init.headers?.AccessKey !== 'storage-key') return json({}, 401);
      if (method === 'PUT') {
        files.set(url.pathname, Buffer.from(init.body));
        return json({}, 201);
      }
      const under = [...files.keys()].filter((path) => path.startsWith(url.pathname));
      if (method === 'DELETE') {
        for (const path of url.pathname.endsWith('/') ? under : [url.pathname]) files.delete(path);
        return json({});
      }
      if (url.pathname.endsWith('/')) {
        return json(under.map((path) => ({ ObjectName: path.slice(url.pathname.length), Length: files.get(path).length, IsDirectory: false })));
      }
      return files.has(url.pathname) ? new Response(files.get(url.pathname)) : json({}, 404);
    }
    if (url.hostname !== 'video.bunnycdn.com') return real(input, init);
    const [, , , kind, guid, sub, lang] = url.pathname.split('/');
    const sending = init.method === 'POST' && init.body ? JSON.parse(init.body) : null;
    // bunny takes a file by its address, and does not say which video it made.
    if (guid === 'fetch') {
      outside.fetched.push(sending);
      const made = { ...outside.videos[0], title: sending.title, status: 2, dateUploaded: new Date().toISOString() };
      outside.videos.push({ ...made, guid: `00000000-0000-4000-8000-0000000001${String(outside.fetched.length).padStart(2, '0')}` });
      return json({ success: true, message: 'OK', statusCode: 200 });
    }
    if (kind === 'collections') return json({ items: [], totalItems: 0 });
    if (kind !== 'videos') return json({});
    if (guid) {
      const video = outside.videos.find((v) => v.guid === guid);
      if (video && sub === 'captions') {
        outside.captions.push({ guid, lang, label: sending.label, vtt: Buffer.from(sending.captionsFile, 'base64').toString('utf8') });
        return json({ success: true });
      }
      if (video && sending?.title) video.title = sending.title;
      return video ? json(video) : json({ message: 'Not found' }, 404);
    }
    const search = (url.searchParams.get('search') || '').toLowerCase();
    const items = outside.videos.filter((v) => v.title.toLowerCase().includes(search));
    const page = Number(url.searchParams.get('page') || 1);
    return json({ items: page === 1 ? items : [], totalItems: items.length, currentPage: page, itemsPerPage: 100 });
  };
  globalThis.fetch = standIn;
  outside.restore = () => {
    globalThis.fetch = real;
  };
  return outside;
}
