// The features in lib/features, through their real routes, this portal's real
// access rules, the real Upstash client and a real Redis. Only signing in,
// bunny.net, and email are stood in for. The same file in each portal.
//
// The world:
//   groups   youth (V1, V3)   deck (V2, V3, V4)
//   videos   V1 youth only · V2 deck only · V3 both · V4 deck only, with a
//            title that a spreadsheet would run
//   viewers  y1 [youth] · d1 [deck]
//   staff    all@ every capability · scoped@ the same, limited to youth
//            mod@ may only moderate comments · owner@ an owner
import fs from 'node:fs';
import path from 'node:path';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { shouldSkip } from './helpers/localRedis';
import { startUpstash } from './helpers/upstash';
import { fakeOutside } from './helpers/outside';
import { addGroup, addStaff, addViewer, DECK, ENV, EVERYTHING, MODERATE, PREFIX, YOUTH } from './helpers/portalWorld';

const guid = (n) => `00000000-0000-4000-8000-00000000000${n}`;
const [V1, V2, V3, V4, GONE] = [1, 2, 3, 4, 9].map(guid);

const state = vi.hoisted(() => ({ email: null }));
vi.mock('../auth0', () => {
  const getSession = async () =>
    state.email ? { user: { email: state.email, name: 'A Person', email_verified: true } } : null;
  return { getSession, auth0: { getSession } };
});
vi.mock('../ratelimit', async (original) => {
  const real = await original();
  const yes = async () => true;
  return { ...real, allowRequest: yes, allow: yes, allowWriting: yes, allowCostly: yes };
});

let upstash;
let outside;
const day = (offset) => new Date(Date.now() + offset * 86400000).toISOString();
const video = (id, title, uploaded) => ({
  guid: id, title, length: 600, status: 4, collectionId: '', dateUploaded: uploaded, views: 1, encodeProgress: 100,
});

async function call(name, { as, method = 'GET', query = {}, body, raw, headers = {} } = {}) {
  if (as !== undefined) state.email = as ? `${as}@x.com` : null;
  const handler = (await import(path.join(process.cwd(), 'pages/api', `${name}.js`))).default;
  const out = { status: 200, body: undefined, headers: {} };
  const res = {
    headersSent: false,
    status: (code) => ((out.status = code), res),
    json: (payload) => ((out.body = payload), (res.headersSent = true), res),
    send: (payload) => ((out.body = payload), (res.headersSent = true), res),
    setHeader: (key, value) => ((out.headers[key.toLowerCase()] = value), res),
    write: (chunk) => (out.chunks = [...(out.chunks || []), Buffer.from(chunk)]),
    end: () => ((res.headersSent = true), res),
    destroy: () => (out.cut = true),
  };
  const req = { method, query, body: body ?? {}, headers: { host: 'portal.example', ...headers }, cookies: {}, socket: {} };
  if (raw) req[Symbol.asyncIterator] = async function* read() { yield raw; };
  await handler(req, res);
  return out;
}
const post = (name, as, body) => call(name, { as, method: 'POST', body });
const del = (name, as, query) => call(name, { as, method: 'DELETE', query });
const portal = () => import('../portal');
const keys = async () => (await upstash.call('KEYS', '*')).sort();

describe.skipIf(shouldSkip)('lib/features', () => {
  beforeAll(async () => {
    upstash = await startUpstash();
    Object.assign(process.env, {
      KV_REST_API_URL: upstash.url,
      KV_REST_API_TOKEN: 'x',
      ADMIN_EMAILS: 'owner@x.com',
      AUTH0_SECRET: '0123456789abcdef0123456789abcdef',
      APP_BASE_URL: 'https://portal.example',
      AUTH0_BASE_URL: 'https://portal.example',
      BUNNY_LIBRARY_ID: '1',
      BUNNY_API_KEY: 'x',
      BUNNY_TOKEN_AUTH_KEY: 'x',
      ...ENV,
    });
  });
  afterAll(async () => {
    outside?.restore();
    await upstash?.stop();
  });
  beforeEach(async () => {
    outside?.restore();
    outside = fakeOutside({
      videos: [
        video(V1, 'Youth night', day(-2)),
        video(V2, 'Deck drill', day(-3)),
        video(V3, 'Safety talk', day(-40)),
        video(V4, '=HYPERLINK("https://evil.example","x")', day(-50)),
      ],
    });
    await upstash.call('FLUSHALL');
    await addGroup(upstash.call, YOUTH, 'Youth', [V1, V3]);
    await addGroup(upstash.call, DECK, 'Deck', [V2, V3, V4]);
    await addViewer(upstash.call, 'y1@x.com', [YOUTH]);
    await addViewer(upstash.call, 'd1@x.com', [DECK]);
    await addStaff(upstash.call, 'all@x.com', EVERYTHING);
    await addStaff(upstash.call, 'scoped@x.com', EVERYTHING, [YOUTH]);
    await addStaff(upstash.call, 'mod@x.com', MODERATE);
    for (const name of [
      'CRON_SECRET', 'RESEND_API_KEY', 'EMAIL_FROM', 'SHARE_FROM_EMAIL', 'BUNNY_STORAGE_ZONE', 'BUNNY_STORAGE_KEY',
      'BUNNY_AUDIO_HOSTNAME', 'BUNNY_AUDIO_TOKEN_KEY', 'BUNNY_CDN_HOSTNAME', 'BACKUP_KEY', 'ANTHROPIC_API_KEY',
      'CLOUDFLARE_ACCOUNT_ID', 'CLOUDFLARE_STREAM_TOKEN', 'VIMEO_TOKEN', 'PEER_PORTALS', 'PEER_SECRET',
    ]) delete process.env[name];
  });

  const VIEWER = [
    'search-moments', 'series', 'my-notes', 'watched', 'required', 'live', 'digest', 'comment-report',
    'watch-extras', 'handouts', 'browse', 'course', 'groups', 'live-chat', 'language', 'ask', 'media', 'nav',
    'playlists', 'picks', 'plans', 'together', 'live-ask', 'checkin',
  ];
  const ADMIN = [
    'tools', 'series', 'required', 'live', 'comments', 'transcript', 'dropoff', 'export', 'backup',
    'handouts', 'handout-part', 'tags', 'courses', 'groupspaces', 'listening', 'summary', 'backup-store',
    'plans', 'signups', 'prepare', 'captions', 'recordings', 'portals',
  ].map((name) => `admin/${name}`);

  describe('who gets in', () => {
    it('is asked of every route built on lib/portal.js', () => {
      const dir = path.join(process.cwd(), 'pages/api');
      const found = fs
        .readdirSync(dir, { recursive: true })
        .filter((file) => file.endsWith('.js') && /lib\/portal['"]/.test(fs.readFileSync(path.join(dir, file), 'utf8')))
        .map((file) => file.replace(/\.js$/, ''));
      // These have gates of their own, tested below and with the comments.
      // Podcast feeds are opened by a token and have their own suite.
      const elsewhere = ['cron/audio', 'unsubscribe', 'comments'];
      expect([...VIEWER, ...ADMIN].sort()).toEqual(found.filter((name) => !elsewhere.includes(name)).sort());
    });

    it.each([...VIEWER, ...ADMIN])('%s refuses a signed-out caller and a stranger', async (name) => {
      const before = await keys();
      for (const as of [null, 'stranger']) {
        for (const method of ['GET', 'POST', 'PUT', 'PATCH', 'DELETE']) {
          const res = await call(name, { as, method });
          expect([401, 403], `${method} as ${as} answered ${res.status}`).toContain(res.status);
        }
      }
      // Nothing was written, apart from what signing in itself may record.
      expect((await keys()).filter((key) => !before.includes(key) && !/observ|verif|seen/i.test(key))).toEqual([]);
    });

    it.each(ADMIN)('%s refuses an ordinary viewer', async (name) => {
      for (const method of ['GET', 'POST', 'DELETE']) expect((await call(name, { as: 'y1', method })).status).toBe(403);
    });

    it('needs the right capability, not any', async () => {
      for (const name of ADMIN) {
        const expected = ['admin/tools', 'admin/comments'].includes(name) ? 200 : 403;
        expect((await call(name, { as: 'mod' })).status, name).toBe(expected);
      }
      expect((await call('admin/tools', { as: 'mod' })).body.sections).toEqual(['comments']);
    });

    it('keeps portal-wide tools from staff limited to a group', async () => {
      expect((await call('admin/tools', { as: 'scoped' })).body).toEqual({
        sections: expect.toSatisfy((list) => [...list].sort().join() === 'captions,comments,dropoff,handouts,summaries,transcripts'),
        exports: [],
      });
      const pick = (await call('admin/tools', { as: 'scoped', query: { pick: '1' } })).body;
      expect(pick.videos.map((v) => v.guid).sort()).toEqual([V1, V3]);
      for (const name of ['series', 'required', 'live', 'backup', 'tags', 'courses', 'groupspaces', 'listening', 'backup-store', 'plans', 'signups', 'prepare', 'recordings', 'portals']) {
        expect((await call(`admin/${name}`, { as: 'scoped' })).status, name).toBe(403);
      }
      for (const type of ['viewers', 'shares', 'activity', 'audit']) {
        expect((await call('admin/export', { as: 'scoped', query: { type } })).status, type).toBe(403);
      }
      for (const name of ['transcript', 'dropoff', 'handouts', 'summary', 'captions']) {
        expect((await call(`admin/${name}`, { as: 'scoped', query: { video: V2 } })).status, name).toBe(404);
        expect((await call(`admin/${name}`, { as: 'scoped', query: { video: V1 } })).status, name).toBe(200);
      }
    });

    it('keeps backups to owners, whatever else someone holds', async () => {
      expect((await call('admin/backup', { as: 'all' })).status).toBe(403);
      expect((await call('admin/backup', { as: 'owner' })).status).toBe(200);
      expect((await call('admin/tools', { as: 'all' })).body.sections).not.toContain('backup');
      expect((await call('admin/tools', { as: 'owner' })).body.sections).toContain('backup');
    });
  });

  describe('series', () => {
    const make = (videoIds) => post('admin/series', 'all', { title: 'Basics', videoIds });

    it('shows each person their own part of it, and what is next', async () => {
      const { id } = (await make([V1, V2, V3])).body.series;
      const mine = (await call('series', { as: 'y1' })).body.series;
      expect(mine[0].videos.map((v) => v.guid)).toEqual([V1, V3]);
      const [place] = (await call('series', { as: 'y1', query: { video: V1 } })).body.places;
      expect(place).toMatchObject({ id, number: 1, total: 2, next: { guid: V3 } });
      // A video they cannot watch is in no series, as far as they can tell.
      expect((await call('series', { as: 'y1', query: { video: V2 } })).body.places).toEqual([]);
    });

    it('does not exist for someone who can watch none of it', async () => {
      const { id } = (await make([V2])).body.series;
      expect((await call('series', { as: 'y1' })).body.series).toEqual([]);
      expect((await call('series', { as: 'y1', query: { id } })).status).toBe(404);
      expect((await call('series', { as: 'd1', query: { id } })).status).toBe(200);
    });

    it('is changed in place and deleted', async () => {
      const { id } = (await make([V1])).body.series;
      await post('admin/series', 'all', { id, title: 'Renamed', videoIds: [V3, V1] });
      expect((await call('admin/series', { as: 'all' })).body.series).toMatchObject([{ id, title: 'Renamed', videoIds: [V3, V1] }]);
      expect((await post('admin/series', 'all', { title: '', videoIds: [V1] })).status).toBe(400);
      expect((await del('admin/series', 'all', { id })).status).toBe(200);
      expect((await call('admin/series', { as: 'all' })).body.series).toEqual([]);
    });
  });

  describe('private notes', () => {
    it('belong to one person, and nobody else can read them', async () => {
      const saved = await post('my-notes', 'y1', { video: V3, at: 75.9, text: '  Ask about this  ' });
      expect(saved.body.note).toMatchObject({ at: 75, text: 'Ask about this' });
      for (const as of ['d1', 'owner']) {
        expect((await call('my-notes', { as, query: { video: V3 } })).body.notes).toEqual([]);
        expect((await call('my-notes', { as })).body.videos).toEqual([]);
        expect((await del('my-notes', as, { video: V3, id: saved.body.note.id })).status).toBe(404);
      }
      expect((await call('my-notes', { as: 'y1' })).body.videos).toMatchObject([{ guid: V3, title: 'Safety talk' }]);
      expect((await del('my-notes', 'y1', { video: V3, id: saved.body.note.id })).status).toBe(200);
      expect((await call('my-notes', { as: 'y1' })).body.videos).toEqual([]);
    });

    it('cannot be used to ask whether a video exists', async () => {
      const hidden = await post('my-notes', 'y1', { video: V2, at: 0, text: 'x' });
      const missing = await post('my-notes', 'y1', { video: GONE, at: 0, text: 'x' });
      expect([hidden.status, hidden.body]).toEqual([404, missing.body]);
    });
  });

  describe('what was watched', () => {
    const play = (as, id, slices) => post('watched', as, { video: id, slices });
    const all = Array.from({ length: 20 }, (_, i) => i);

    it('counts each viewer once per part, and staff not at all', async () => {
      await play('y1', V3, [0, 1]);
      await play('y1', V3, [1, 2]);
      await play('d1', V3, [0]);
      await play('all', V3, all);
      const { slices } = (await call('admin/dropoff', { as: 'all', query: { video: V3 } })).body;
      expect(slices.slice(0, 4)).toEqual([2, 1, 1, 0]);
    });

    it('refuses nonsense and videos the caller cannot watch', async () => {
      expect((await play('y1', V3, [20, -1, 'x'])).status).toBe(400);
      expect((await play('y1', V2, [0])).status).toBe(404);
    });

    it('drives required viewing and its report', async () => {
      const made = await post('admin/required', 'all', {
        title: 'Induction', groupIds: [YOUTH], videoIds: [V1, V2, V3], due: '2030-02-01',
      });
      const { id } = made.body.required;
      const [item] = (await call('required', { as: 'y1' })).body.required;
      expect(item).toMatchObject({ title: 'Induction', due: '2030-02-01', left: 2 });
      expect(item.videos.map((v) => v.guid)).toEqual([V1, V3]);
      expect((await call('required', { as: 'd1' })).body.required).toEqual([]);

      await play('y1', V1, all);
      await play('y1', V3, [18, 19]); // jumped to the end
      expect((await call('required', { as: 'y1' })).body.required[0].left).toBe(1);

      const { report } = (await call('admin/required', { as: 'all', query: { id } })).body;
      expect(report.members).toHaveLength(1);
      expect(report.members[0]).toMatchObject({ email: 'y1@x.com', finished: 1, owed: 2, done: false });
      expect(report.members[0].videos.map((v) => v.state)).toEqual(['finished', 'hidden', 'started']);
    });

    it('does not accept a group that is not there, or a date that is not one', async () => {
      const ask = (fields) =>
        post('admin/required', 'all', { title: 'T', groupIds: [YOUTH], videoIds: [V1], ...fields });
      expect((await ask({ groupIds: ['nope-1'] })).status).toBe(400);
      expect((await ask({ due: '2030-02-31' })).status).toBe(400);
      expect((await ask({})).status).toBe(200);
    });
  });

  describe('live events', () => {
    const plan = (fields) =>
      post('admin/live', 'all', {
        title: 'Service', startsAt: day(1), embedUrl: 'https://youtu.be/abcdefghijk', groupIds: [YOUTH], ...fields,
      });

    it('are shown to their group, and the address only once it opens', async () => {
      await plan({});
      await plan({ title: 'Now', startsAt: day(-0.01) });
      await plan({ title: 'Over', startsAt: day(-2) });
      const { events } = (await call('live', { as: 'y1' })).body;
      const shown = Object.fromEntries(events.map((e) => [e.title, e.embedUrl]));
      expect(shown).toEqual({ Service: null, Now: 'https://www.youtube-nocookie.com/embed/abcdefghijk' });
      expect((await call('live', { as: 'd1' })).body.events).toEqual([]);
    });

    it('frame only known services', async () => {
      for (const embedUrl of [
        'https://evil.example/embed/1', 'javascript:alert(1)', 'http://youtu.be/abcdefghijk',
        'https://youtube.com.evil.example/live/abcdefghijk', 'https://user@youtu.be/abcdefghijk',
      ]) {
        expect((await plan({ embedUrl })).status, embedUrl).toBe(400);
      }
      expect((await plan({ groupIds: ['nope-1'] })).status).toBe(400);
    });
  });

  describe('transcripts', () => {
    const cues = [
      { start: 0, end: 4, text: 'Welcome everyone' },
      { start: 4, end: 9, text: 'Turn to Philippians chapter two' },
      { start: 9, end: 14, text: 'and verse five about Filipi' },
      { start: 14, end: 20, text: 'The bench in Filipi' },
    ];
    beforeEach(async () => {
      const { saveTranscriptCues } = await portal();
      await saveTranscriptCues(V3, null, cues);
      await saveTranscriptCues(V2, null, [{ start: 30, end: 33, text: 'Welcome everyone to the deck' }]);
    });

    it('says when a phrase is said, for videos the caller can watch', async () => {
      const ask = (as, q) => call('search-moments', { as, query: { q, ids: [V1, V2, V3].join(',') } });
      expect((await ask('y1', 'welcome everyone')).body.moments).toEqual({ [V3]: expect.objectContaining({ at: 0 }) });
      expect((await ask('d1', 'Welcome, EVERYONE')).body.moments[V2].at).toBe(30);
      // Said across two lines.
      expect((await ask('y1', 'chapter two and verse')).body.moments[V3].at).toBe(4);
    });

    it('finds the passages mentioned', async () => {
      const { spokenLabels } = await import('../features/spokenStore');
      const labels = (await spokenLabels([V3]))[V3];
      expect(labels.join()).toMatch(/^Philippians 2/);
    });

    it('can be corrected, and stays corrected when fetched again', async () => {
      const save = (body) => post('admin/transcript', 'all', { video: V3, ...body });
      const read = async () => (await call('admin/transcript', { as: 'all', query: { video: V3 } })).body.cues.map((c) => c.text);

      const preview = await save({ find: 'filipi', replacement: 'Philippi', preview: true });
      expect(preview.body.changed).toBe(2);
      expect(await read()).toEqual(cues.map((c) => c.text));

      expect((await save({ find: 'filipi', replacement: 'Philippi' })).body.changed).toBe(2);
      expect((await save({ edits: [{ index: 0, from: 'Welcome everyone', to: 'Welcome, all' }] })).body.changed).toBe(1);
      const fixed = ['Welcome, all', cues[1].text, 'and verse five about Philippi', 'The bench in Philippi'];
      expect(await read()).toEqual(fixed);

      const { saveTranscriptCues } = await portal();
      await saveTranscriptCues(V3, null, cues);
      expect(await read()).toEqual(fixed);

      // Put back to what was heard: no longer a correction.
      await save({ edits: [{ index: 0, from: 'Welcome, all', to: 'Welcome everyone' }] });
      await saveTranscriptCues(V3, null, cues);
      expect((await read())[0]).toBe('Welcome everyone');
    });

    it('refuses anything that is not words or a list of edits', async () => {
      for (const body of [{}, { edits: 'abc' }, { edits: { length: 1 } }, { find: ['a'], replacement: 'b' }, { find: ' ' }]) {
        expect((await post('admin/transcript', 'all', { video: V3, ...body })).status).toBe(400);
      }
    });

    it('refuses an edit to a line that has since changed', async () => {
      const res = await post('admin/transcript', 'all', { video: V3, edits: [{ index: 0, from: 'Something else', to: 'x' }] });
      expect(res.status).toBe(409);
    });
  });

  describe('comments', () => {
    const param = PREFIX === 'fable2:' ? 'guid' : 'videoId';
    const say = (as, text, parentId) => post('comments', as, { [param]: V3, text, ...(parentId ? { parentId } : {}) });

    it('take replies one level deep', async () => {
      const first = (await say('y1', 'First')).body.comment;
      const reply = (await say('d1', 'Reply', first.id)).body.comment;
      const again = (await say('y1', 'Reply to the reply', reply.id)).body.comment;
      expect([reply.parentId, again.parentId]).toEqual([first.id, first.id]);
      expect((await say('y1', 'To nobody', 'c00000000')).status).toBe(404);
      const listed = (await call('comments', { as: 'd1', query: { [param]: V3 } })).body.comments;
      expect(listed).toHaveLength(3);
      expect(JSON.stringify(listed)).not.toContain('@x.com');
    });

    it('can be reported once each, kept or removed', async () => {
      const { id } = (await say('y1', 'Hmm')).body.comment;
      const report = (as) => post('comment-report', as, { video: V3, id });
      for (const as of ['d1', 'd1', 'y1']) expect((await report(as)).status).toBe(200);
      const list = async (as = 'mod') => (await call('admin/comments', { as })).body;
      expect((await list()).reported).toMatchObject([{ id, reports: 2, title: 'Safety talk' }]);
      // Who reported it is not recorded in the clear.
      expect(JSON.stringify(await upstash.call('HGETALL', `${PREFIX}commentreports`))).not.toContain('@');
      await post('admin/comments', 'mod', { video: V3, id });
      expect((await list()).reported).toEqual([]);
      expect((await list()).recent).toHaveLength(1);
      await report('d1');
      await del('admin/comments', 'mod', { video: V3, id });
      expect(await list()).toEqual({ reported: [], recent: [], total: 0 });
    });

    it('show addresses only to staff who can read the viewer list, and limited staff only their videos', async () => {
      await post('comments', 'd1', { [param]: V2, text: 'On deck' });
      const mine = (await say('d1', 'On both')).body.comment;
      const list = async (as) => (await call('admin/comments', { as })).body.recent;
      expect((await list('all')).map((c) => c.email)).toEqual(['d1@x.com', 'd1@x.com']);
      expect(JSON.stringify(await list('mod'))).not.toContain('@x.com');
      const scoped = await list('scoped');
      expect(scoped.map((c) => c.id)).toEqual([mine.id]);
      expect(JSON.stringify(scoped)).not.toContain('@x.com');
      const other = (await list('all')).find((c) => c.video === V2);
      expect((await del('admin/comments', 'scoped', { video: V2, id: other.id })).status).toBe(404);
    });
  });

  describe('the weekly email', () => {
    const secret = 'a-configured-secret-0123456789';
    const configure = () =>
      Object.assign(process.env, {
        CRON_SECRET: secret, RESEND_API_KEY: 'x', EMAIL_FROM: 'Portal <p@x.com>', SHARE_FROM_EMAIL: 'p@x.com',
      });
    const run = async () => {
      const res = await call('cron/daily', { as: null, headers: { authorization: `Bearer ${secret}` } });
      return { status: res.status, body: res.body?.digest, all: res.body };
    };
    // A Friday, the day it goes out.
    // Modules afresh each time: one portal keeps its library in memory by the clock.
    beforeEach(() => {
      vi.resetModules();
      vi.useFakeTimers({ toFake: ['Date'], now: new Date('2027-01-08T07:00:00Z') });
      outside.videos.forEach((v, i) => (v.dateUploaded = day([-2, -3, -40, -50][i])));
    });
    afterEach(() => {
      vi.useRealTimers();
      vi.resetModules();
    });

    it('is not offered until it can be sent, and its job does not exist', async () => {
      expect((await call('digest', { as: 'y1' })).body).toEqual({ available: false, on: false });
      expect((await post('digest', 'y1', { on: true })).status).toBe(409);
      expect((await run()).status).toBe(404);
      process.env.CRON_SECRET = secret;
      expect((await run()).body.skipped).toBeTruthy();
      expect((await call('cron/daily', { as: 'owner' })).status).toBe(401);
    });

    it('goes once a week to those who asked, naming only what they can watch', async () => {
      configure();
      expect((await post('digest', 'y1', { on: true })).body).toEqual({ on: true });
      await post('digest', 'd1', { on: true });
      expect((await run()).body).toMatchObject({ sent: 2, failed: 0 });
      expect((await run()).body).toMatchObject({ sent: 0 });
      const mail = outside.sent.find((m) => JSON.stringify(m.to).includes('y1@x.com'));
      expect(mail.text).toContain('Youth night');
      expect(mail.text).not.toContain('Deck drill');
      expect(mail.subject).toMatch(/^This week: /);
      expect(mail.headers['List-Unsubscribe-Post']).toBe('List-Unsubscribe=One-Click');
    });

    it('is in the language its reader chose', async () => {
      configure();
      await post('digest', 'y1', { on: true });
      expect((await post('language', 'y1', { language: 'xx' })).status).toBe(400);
      await post('language', 'y1', { language: 'es' });
      await run();
      expect(outside.sent[0].subject).toMatch(/^Esta semana: /);
      expect(outside.sent[0].text).toContain('Nuevo esta semana');
      expect(outside.sent[0].text).toContain('Youth night');
    });

    it('is tried again after a failure', async () => {
      configure();
      await post('digest', 'y1', { on: true });
      outside.mailFails = true;
      expect((await run()).body).toMatchObject({ sent: 0, failed: 1 });
      outside.mailFails = false;
      expect((await run()).body).toMatchObject({ sent: 1, failed: 0 });
    });

    it('stops from its own link, without signing in, for that address only', async () => {
      configure();
      await post('digest', 'y1', { on: true });
      await post('digest', 'd1', { on: true });
      await run();
      const mail = outside.sent.find((m) => JSON.stringify(m.to).includes('y1@x.com'));
      const link = new URL(mail.headers['List-Unsubscribe'].slice(1, -1));
      const token = link.searchParams.get('token');
      expect((await call('unsubscribe', { as: null, query: { token } })).status).toBe(405);
      for (const bad of [undefined, '', 'x', `${token}x`, `${Buffer.from('d1@x.com').toString('base64url')}.${token.split('.')[1]}`]) {
        expect((await call('unsubscribe', { as: null, method: 'POST', query: { token: bad } })).status).toBe(403);
      }
      expect((await call('unsubscribe', { as: null, method: 'POST', query: { token } })).status).toBe(200);
      expect((await call('digest', { as: 'y1' })).body.on).toBe(false);
      expect((await call('digest', { as: 'd1' })).body.on).toBe(true);
    });
  });

  describe('files', () => {
    it('export what the screen shows, safe to open in a spreadsheet', async () => {
      await post('watched', 'd1', { video: V4, slices: [0, 1] });
      const get = (type) => call('admin/export', { as: 'all', query: { type } });
      const activity = await get('activity');
      expect(activity.headers['content-disposition']).toMatch(/^attachment; filename="activity-/);
      expect(activity.body).toContain('d1@x.com');
      expect(activity.body).toContain(`"'=HYPERLINK(""https://evil.example"",""x"")"`);
      const viewers = (await get('viewers')).body.split('\r\n');
      expect(viewers.find((line) => line.startsWith('y1@x.com'))).toContain('Youth');
      expect((await get('shares')).status).toBe(200);
      expect((await get('audit')).body).toContain('export.csv');
      expect((await get('everything')).status).toBe(400);
    });

    const backUp = async () => {
      const entries = [];
      let from = '';
      let format;
      do {
        const { body } = await call('admin/backup', { as: 'owner', query: { from } });
        entries.push(...body.entries);
        format = body.format;
        from = body.next;
      } while (from);
      return { format, entries };
    };
    const dump = async (skip) => {
      const out = {};
      for (const key of await keys()) if (!skip.test(key)) out[key] = await upstash.call('DUMP', key).catch(() => null);
      return out;
    };

    it('back up and restore everything exactly', async () => {
      await post('my-notes', 'y1', { video: V3, at: 1, text: 'Ünïcode "quotes" 🎉' });
      await upstash.call('SET', `${PREFIX}odd`, '007', 'EX', '500');
      await upstash.call('ZADD', `${PREFIX}scores`, '1.5', 'a');
      await upstash.call('RPUSH', `${PREFIX}listed`, 'b', 'a', 'b');
      await upstash.call('SET', 'someone-elses', 'x');
      await (await portal()).saveTranscriptCues(V3, null, [{ start: 0, end: 1, text: 'Hello there' }]);
      const backup = await backUp();
      const names = backup.entries.map((e) => e.name);
      expect(names).toContain('odd');
      expect(names.filter((name) => /^transcript|^rl|push|feed/.test(name))).toEqual([]);

      const volatile = /audit|transcript|seen|observ|spokenrefs|someone-elses/i;
      const before = await dump(volatile);
      await upstash.call('FLUSHALL');
      const res = await post('admin/backup', 'owner', { ...backup, confirm: 'RESTORE', last: true });
      expect(res.body).toEqual({ written: backup.entries.length });
      const after = await dump(volatile);
      expect(Object.keys(after)).toEqual(Object.keys(before));
      expect(await upstash.call('GET', `${PREFIX}odd`)).toBe('007');
      expect(Number(await upstash.call('TTL', `${PREFIX}odd`))).toBeGreaterThan(400);
      expect(await upstash.call('LRANGE', `${PREFIX}listed`, '0', '-1')).toEqual(['b', 'a', 'b']);
      expect((await call('my-notes', { as: 'y1' })).body.videos[0].notes[0].text).toBe('Ünïcode "quotes" 🎉');
      expect((await call('admin/audit', { as: 'owner' })).status).toBe(200);
    });

    it('restore nothing from a part with anything unexpected in it', async () => {
      const good = { name: 'odd', type: 'string', ttl: 0, values: ['1'] };
      const send = (entry, extra = {}) =>
        post('admin/backup', 'owner', { format: 'portal-backup-1', confirm: 'RESTORE', entries: [good, entry], ...extra });
      for (const bad of [
        { ...good, name: 'push_subs' }, { ...good, type: 'stream' }, { ...good, values: [1] },
        { ...good, type: 'hash' }, { ...good, name: 'a\nb' }, null,
      ]) {
        expect((await send(bad)).status).toBe(400);
      }
      expect((await send(good, { confirm: 'yes' })).status).toBe(400);
      expect((await send(good, { format: 'other' })).status).toBe(400);
      expect(await upstash.call('EXISTS', `${PREFIX}odd`)).toBe(0);
    });
  });

  describe('speakers and topics', () => {
    const tag = (body) => post('admin/tags', 'all', body);
    it('are listed from the videos a viewer can watch, and no others', async () => {
      await tag({ videoIds: [V1, V3, GONE], add: { speakers: ['Jo Park', 'jo park'], topics: ['Prayer'] } });
      await tag({ videoIds: [V2], add: { speakers: ['Hidden Person'] } });
      await tag({ speaker: { name: 'Jo Park', bio: 'Chaplain' } });
      const mine = (await call('browse', { as: 'y1' })).body;
      expect(mine.speakers).toEqual([{ name: 'Jo Park', count: 2 }]);
      expect(JSON.stringify(mine)).not.toContain('Hidden');
      expect((await call('browse', { as: 'y1', query: { speaker: 'JO PARK' } })).body).toMatchObject({
        speaker: { name: 'Jo Park', bio: 'Chaplain' }, videos: [{ guid: V1 }, { guid: V3 }],
      });
      expect((await call('browse', { as: 'y1', query: { speaker: 'Hidden Person' } })).status).toBe(404);
    });

    it('are added to and taken off many at once, and renamed everywhere', async () => {
      await tag({ videoIds: [V1, V2], add: { speakers: ['Jo'], topics: ['Prayer'] } });
      await tag({ videoIds: [V1], remove: { topics: ['prayer'] }, add: { speakers: ['Sam'] } });
      await tag({ rename: { kind: 'speakers', from: 'Jo', to: 'Jo Park' } });
      const { tags } = (await call('admin/tags', { as: 'all' })).body;
      expect(tags).toEqual({ [V1]: { speakers: ['Jo Park', 'Sam'], topics: [] }, [V2]: { speakers: ['Jo Park'], topics: ['Prayer'] } });
    });
  });

  describe('handouts', () => {
    const store = () => Object.assign(process.env, { BUNNY_STORAGE_ZONE: 'zone', BUNNY_STORAGE_KEY: 'storage-key' });
    const upload = async (as, where, bytes, { name = 'notes.pdf' } = {}) => {
      const made = await post('admin/handouts', as, { ...where, kind: 'file', title: 'Notes', name, size: bytes.length });
      if (made.status !== 200) return made;
      const { id, parts } = made.body.handout;
      const size = 3 * 1024 * 1024;
      let last;
      for (let part = 0; part < parts; part += 1) {
        last = await call('admin/handout-part', {
          as, method: 'PUT', query: { ...where, id, part: String(part) }, raw: bytes.subarray(part * size, (part + 1) * size),
        });
      }
      return { ...last, id };
    };
    const pdf = (size) => Buffer.concat([Buffer.from('%PDF-1.7'), Buffer.alloc(size - 8, 7)]);

    it('reach whoever can watch the video, and nobody else', async () => {
      store();
      const bytes = pdf(7 * 1024 * 1024);
      const { id } = await upload('all', { video: V2 }, bytes);
      const open = (as) => call('handouts', { as, query: { video: V2, id } });
      const res = await open('d1');
      expect(Buffer.concat(res.chunks).equals(bytes)).toBe(true);
      expect(res.headers).toMatchObject({
        'content-type': 'application/pdf', 'x-content-type-options': 'nosniff', 'content-disposition': expect.stringMatching(/^inline; filename/),
      });
      expect((await open('y1')).status).toBe(404);
      expect((await call('handouts', { as: 'y1', query: { video: V2 } })).status).toBe(404);
      // Nor by naming a video they can watch.
      expect((await call('handouts', { as: 'y1', query: { video: V1, id } })).status).toBe(404);
      expect((await call('watch-extras', { as: 'd1', query: { video: V2 } })).body.handouts).toMatchObject([{ id, title: 'Notes' }]);
      await del('admin/handouts', 'all', { video: V2, id });
      expect(outside.files.size).toBe(0);
    });

    it('appear only once every part has arrived, in order and as described', async () => {
      store();
      const bytes = pdf(4 * 1024 * 1024);
      const made = await post('admin/handouts', 'all', { video: V3, kind: 'file', title: 'N', name: 'n.pdf', size: bytes.length });
      const { id } = made.body.handout;
      const part = (n, raw) => call('admin/handout-part', { as: 'all', method: 'PUT', query: { video: V3, id, part: n }, raw });
      const first = bytes.subarray(0, 3 * 1024 * 1024);
      expect((await part('1', bytes.subarray(3 * 1024 * 1024))).status).toBe(409);
      expect((await part('0', first.subarray(1))).status).toBe(400);
      expect((await part('0', Buffer.alloc(first.length, 1))).status).toBe(400);
      expect((await part('0', first)).status).toBe(200);
      expect((await call('handouts', { as: 'y1', query: { video: V3 } })).body.handouts).toEqual([]);
      expect((await call('handouts', { as: 'y1', query: { video: V3, id } })).status).toBe(404);
      expect((await part('1', bytes.subarray(3 * 1024 * 1024))).status).toBe(200);
      expect((await call('handouts', { as: 'y1', query: { video: V3 } })).body.handouts).toHaveLength(1);
    });

    it('can be links and questions with no storage, but not scripts or files', async () => {
      const add = (body) => post('admin/handouts', 'all', { video: V3, title: 'T', ...body });
      expect((await add({ kind: 'link', url: 'https://example.org/a' })).status).toBe(200);
      expect((await add({ kind: 'questions', text: 'What stood out?' })).status).toBe(200);
      for (const url of ['javascript:alert(1)', 'http://example.org', 'https://a:b@example.org', '']) {
        expect((await add({ kind: 'link', url })).status).toBe(400);
      }
      expect((await add({ kind: 'file', name: 'a.pdf', size: 10 })).status).toBe(400);
      store();
      for (const name of ['a.html', 'a.svg', 'a.exe', 'a']) expect((await add({ kind: 'file', name, size: 10 })).status).toBe(400);
    });

    it('on a series reach whoever can watch part of it, and are for library-wide staff to add', async () => {
      const { id } = (await post('admin/series', 'all', { title: 'S', videoIds: [V2] })).body.series;
      const add = (as) => post('admin/handouts', as, { series: id, kind: 'questions', title: 'Q', text: 'Why?' });
      expect((await add('scoped')).status).toBe(404);
      expect((await post('admin/handouts', 'scoped', { video: V2, kind: 'questions', title: 'Q', text: 'Why?' })).status).toBe(404);
      expect((await add('all')).status).toBe(200);
      expect((await call('handouts', { as: 'd1', query: { series: id } })).body.handouts).toHaveLength(1);
      expect((await call('handouts', { as: 'y1', query: { series: id } })).status).toBe(404);
    });
  });

  describe('courses', () => {
    const quiz = [
      { question: 'Two plus two?', options: ['Three', 'Four'], answer: 1 },
      { question: 'Port is?', options: ['Left', 'Right'], answer: 0 },
    ];
    const all = Array.from({ length: 20 }, (_, i) => i);
    let id;
    beforeEach(async () => {
      id = (await post('admin/series', 'all', { title: 'Basics', videoIds: [V1, V2, V3] })).body.series.id;
      await post('admin/courses', 'all', { series: id, passMark: 100, quizzes: { [V1]: quiz, [V2]: quiz } });
    });
    const state = async (as) => (await call('course', { as, query: { series: id } })).body.course;

    it('never send out the answers, or a quiz on a video the viewer cannot watch', async () => {
      const res = await call('course', { as: 'y1', query: { series: id, video: V1 } });
      expect(res.body.questions).toEqual(quiz.map(({ question, options }) => ({ question, options })));
      expect((await call('course', { as: 'y1', query: { series: id, video: V2 } })).status).toBe(404);
      expect((await post('course', 'y1', { series: id, video: V2, answers: [1, 0] })).status).toBe(404);
    });

    it('give a certificate for what the viewer can see, once all of it is done', async () => {
      const claim = () => post('course', 'y1', { series: id, name: 'Y. One' });
      expect((await post('course', 'y1', { series: id, video: V1, answers: [1, 1] })).body).toMatchObject({ score: 1, passed: false, wrong: [1] });
      expect((await post('course', 'y1', { series: id, video: V1, answers: [1, 0] })).body.passed).toBe(true);
      await post('course', 'y1', { series: id, video: V1, answers: 'nonsense' }); // does not lose the pass
      expect((await claim()).status).toBe(409);
      for (const v of [V1, V3]) await post('watched', 'y1', { video: v, slices: all });
      expect(await state('y1')).toMatchObject({ complete: true, certificate: null });
      const { certificate } = (await claim()).body;
      expect(certificate).toMatchObject({ name: 'Y. One', title: 'Basics' });
      expect((await claim()).body.certificate.id).toBe(certificate.id);
      const see = async (as) => (await call('course', { as, query: { certificate: certificate.id } })).status;
      expect([await see('y1'), await see('d1'), await see('mod'), await see('scoped'), await see('all')]).toEqual([200, 404, 404, 404, 200]);
      const report = (await call('admin/courses', { as: 'all', query: { report: id } })).body;
      expect(report.people).toMatchObject([{ email: 'y1@x.com', passed: 1 }]);
    });

    it('refuse a quiz that could not be answered', async () => {
      for (const bad of [{ question: '', options: ['a', 'b'], answer: 0 }, { question: 'q', options: ['a'], answer: 0 }, { question: 'q', options: ['a', 'b'], answer: 2 }]) {
        expect((await post('admin/courses', 'all', { series: id, quizzes: { [V1]: [bad] } })).status).toBe(400);
      }
    });
  });

  describe('group pages', () => {
    const open = (leaders = ['d1@x.com']) => post('admin/groupspaces', 'all', { id: YOUTH, leaders });
    const see = (as) => call('groups', { as, query: { id: YOUTH } });

    it('are for members and leaders, and for nobody else, staff included', async () => {
      expect((await see('y1')).status).toBe(404);
      await open();
      expect([(await see('y1')).status, (await see('d1')).status, (await see('all')).status, (await see('owner')).status]).toEqual([200, 200, 404, 404]);
      expect((await call('groups', { as: 'y1' })).body.groups).toEqual([{ id: YOUTH, name: 'Youth', leader: false }]);
      expect((await call('groups', { as: 'all' })).body.groups).toEqual([]);
      expect((await open(['nobody@x.com'])).status).toBe(400);
    });

    it('show a leader how members are doing by name, and never an address', async () => {
      await open();
      await post('admin/required', 'all', { title: 'R', groupIds: [YOUTH], videoIds: [V1, V2] });
      const before = (await see('d1')).body.group;
      expect(before).toMatchObject({ leader: true, members: [], unnamed: 1 });
      const mine = (await see('y1')).body.group;
      expect(mine.members).toBeUndefined();
      expect(mine.required[0].videos.map((v) => v.guid)).toEqual([V1]);
      await post('groups', 'y1', { id: YOUTH, text: 'Hello' });
      const after = (await see('d1')).body.group;
      expect(after).toMatchObject({ unnamed: 0, members: [{ finished: 0, total: 1 }], posts: [{ text: 'Hello', canDelete: true }] });
      expect(JSON.stringify([mine, after])).not.toContain('@x.com');
    });

    it('let people take back their own words, and leaders anything', async () => {
      await open();
      const { post: theirs } = (await post('groups', 'd1', { id: YOUTH, text: 'Mine' })).body;
      expect((await del('groups', 'y1', { id: YOUTH, post: theirs.id })).status).toBe(404);
      const { post: own } = (await post('groups', 'y1', { id: YOUTH, text: 'Own' })).body;
      expect((await del('groups', 'd1', { id: YOUTH, post: own.id })).status).toBe(200);
      expect((await post('groups', 'y1', { id: YOUTH, note: 'x' })).status).toBe(403);
      expect((await post('groups', 'd1', { id: YOUTH, note: 'Read this' })).status).toBe(200);
      expect((await see('y1')).body.group.note).toBe('Read this');
    });

    it('go with the group', async () => {
      await open();
      await post('groups', 'y1', { id: YOUTH, text: 'Hello' });
      const param = PREFIX === 'fablevideo:' ? { name: 'Youth' } : { id: YOUTH, groupId: YOUTH };
      const res = await call('admin/groups', { as: 'owner', method: 'DELETE', query: param, body: param });
      expect(res.status).toBe(200);
      expect((await keys()).filter((key) => /groupposts/.test(key))).toEqual([]);
      expect(await upstash.call('HGETALL', `${PREFIX}groupspaces`)).toEqual([]);
    });
  });

  describe('around a live event', () => {
    const plan = async (fields) =>
      (await post('admin/live', 'all', {
        title: 'Service, evening', startsAt: day(-0.01), embedUrl: 'https://youtu.be/abcdefghijk', groupIds: [YOUTH], chat: true, ...fields,
      })).body.event;

    it('chat is for the people it is for, and can be moderated', async () => {
      const { id } = await plan({});
      const say = (as, text) => post('live-chat', as, { event: id, text });
      const read = async (as) => (await call('live-chat', { as, query: { event: id } })).body.messages;
      const mine = (await say('y1', 'Amen "here"')).body.message;
      expect((await say('d1', 'x')).status).toBe(404);
      const seen = await read('mod');
      expect(seen).toMatchObject([{ id: mine.id, text: 'Amen "here"', canDelete: true }]);
      expect(JSON.stringify(seen)).not.toContain('@x.com');
      expect((await del('live-chat', 'mod', { event: id, id: mine.id })).status).toBe(200);
      expect(await read('y1')).toEqual([]);
      const quiet = await plan({ chat: false });
      expect((await post('live-chat', 'y1', { event: quiet.id, text: 'x' })).status).toBe(404);
    });

    it('reminds those who asked, once, while they may still see it', async () => {
      Object.assign(process.env, { CRON_SECRET: 'a-configured-secret-0123456789', RESEND_API_KEY: 'x', EMAIL_FROM: 'Portal <p@x.com>', SHARE_FROM_EMAIL: 'p@x.com' });
      const { id } = await plan({ startsAt: day(0.3) });
      const later = await plan({ startsAt: day(3) });
      expect((await post('live', 'd1', { id, remind: true })).status).toBe(404);
      for (const event of [id, later.id]) await post('live', 'y1', { id: event, remind: true });
      expect((await call('live', { as: 'y1' })).body.events.map((e) => e.remind)).toEqual([true, true]);
      const run = () => call('cron/daily', { as: null, headers: { authorization: 'Bearer a-configured-secret-0123456789' } });
      expect((await run()).body.reminders).toEqual({ reminded: 1, failed: 0 });
      expect((await run()).body.reminders).toEqual({ reminded: 0, failed: 0 });
      expect(outside.sent.filter((m) => /Live today/.test(m.subject))).toHaveLength(1);
    });

    it('gives a calendar entry without the stream in it', async () => {
      const { id } = await plan({ startsAt: day(1) });
      const res = await call('live', { as: 'y1', query: { ics: id } });
      expect(res.body).toContain('SUMMARY:Service\\, evening');
      expect(res.body).not.toMatch(/youtu/);
      expect((await call('live', { as: 'd1', query: { ics: id } })).status).toBe(404);
    });

    it('leads to the recording afterwards, for those who can watch it', async () => {
      await plan({ startsAt: day(-2), recordingId: V2, groupIds: [] });
      expect((await call('live', { as: 'd1' })).body.past).toMatchObject([{ recordingId: V2 }]);
      expect((await call('live', { as: 'y1' })).body.past).toEqual([]);
    });
  });

  describe('weekly backups', () => {
    const settings = { BUNNY_STORAGE_ZONE: 'zone', BUNNY_STORAGE_KEY: 'storage-key', BACKUP_KEY: 'a passphrase of some length' };
    it('are encrypted, open to owners alone, and restore', async () => {
      expect((await call('admin/backup-store', { as: 'owner' })).body.problem).toBeTruthy();
      Object.assign(process.env, settings);
      await post('my-notes', 'y1', { video: V3, at: 1, text: 'Keep me' });
      const { name } = (await post('admin/backup-store', 'owner', {})).body;
      expect((await call('admin/backup-store', { as: 'all', query: { name } })).status).toBe(403);
      const [stored] = [...outside.files.values()];
      expect(stored.includes('Keep me')).toBe(false);
      const res = await call('admin/backup-store', { as: 'owner', query: { name } });
      const file = JSON.parse(Buffer.concat(res.chunks).toString());
      await upstash.call('FLUSHALL');
      expect((await post('admin/backup', 'owner', { ...file, confirm: 'RESTORE', last: true })).status).toBe(200);
      expect((await call('my-notes', { as: 'y1' })).body.videos[0].notes[0].text).toBe('Keep me');
      process.env.BACKUP_KEY = 'a different passphrase here';
      expect((await call('admin/backup-store', { as: 'owner', query: { name } })).status).toBe(409);
      expect((await call('admin/backup-store', { as: 'owner', query: { name: '../x' } })).status).toBe(404);
    });
    it('are made once a week, and the newest eight kept', async () => {
      Object.assign(process.env, settings);
      const { weeklyBackup, listBackups } = await import('../features/backupStore');
      const at = (n) => Date.parse('2027-01-04T07:00:00Z') + n * 86400000;
      expect(await weeklyBackup(at(0))).toHaveProperty('name');
      expect(await weeklyBackup(at(1))).toHaveProperty('skipped');
      for (let week = 1; week < 10; week += 1) await weeklyBackup(at(7 * week));
      const names = (await listBackups()).map((b) => b.name);
      expect(names).toHaveLength(8);
      expect(names[0]).toBe('portal-20270308T070000Z.backup');
    });
  });

  describe('asking the library', () => {
    beforeEach(async () => {
      const { saveTranscriptCues } = await portal();
      await saveTranscriptCues(V3, null, [{ start: 40, end: 45, text: 'The muster station is by the lifeboat' }]);
      await saveTranscriptCues(V2, null, [{ start: 5, end: 9, text: 'The muster station secret for deck' }]);
    });
    const ask = (as) => post('ask', as, { question: 'Where do we muster?' });

    it('does not exist without a key', async () => {
      expect((await ask('y1')).status).toBe(404);
    });
    it('sends only what the person asking can watch, and links only to what it was given', async () => {
      process.env.ANTHROPIC_API_KEY = 'x';
      outside.answers.push({ phrases: ['muster station'] }, { found: true, answer: 'By the lifeboat.', passages: [1, 7] });
      const res = await ask('y1');
      expect(res.body).toMatchObject({ found: true, sources: [{ guid: V3, at: 40 }] });
      expect(res.body.sources).toHaveLength(1);
      expect(JSON.stringify(outside.asked)).not.toMatch(/secret for deck|@x\.com/);
    });
    it('says so when nothing answers, when refused, and when the day is spent', async () => {
      process.env.ANTHROPIC_API_KEY = 'x';
      outside.answers.push({ phrases: ['muster station'] }, { found: true, answer: 'Made up.', passages: [] });
      expect((await ask('y1')).body).toMatchObject({ found: false, sources: [] });
      outside.answers.push({ stop_reason: 'refusal', content: [] });
      expect((await ask('y1')).status).toBe(502);
      process.env.AI_DAILY_LIMIT = '2';
      expect((await ask('y1')).status).toBe(429);
      delete process.env.AI_DAILY_LIMIT;
    });
    it('drafts a summary for staff, and shows viewers only what was saved', async () => {
      process.env.ANTHROPIC_API_KEY = 'x';
      const { saveTranscriptCues } = await portal();
      await saveTranscriptCues(V3, null, [{ start: 0, end: 9, text: 'Safety on board matters. '.repeat(20) }]);
      outside.answers.push({ summary: 'About safety.' });
      expect((await post('admin/summary', 'all', { video: V3, draft: true })).body.text).toBe('About safety.');
      const seen = async () => (await call('watch-extras', { as: 'y1', query: { video: V3 } })).body.summary;
      expect(await seen()).toBe(null);
      await post('admin/summary', 'all', { video: V3, text: 'About safety.' });
      expect(await seen()).toBe('About safety.');
      expect((await post('admin/summary', 'scoped', { video: V2, draft: true })).status).toBe(404);
    });
  });

  describe('listening and saving for offline', () => {
    const on = (body) => post('admin/listening', 'all', body);
    const get = (as, id, use) => call('media', { as, query: { video: id, for: use } });
    it('are off until turned on, and then only for videos the caller can watch', async () => {
      process.env.BUNNY_CDN_HOSTNAME = 'cdn.example';
      expect((await get('y1', V1, 'listen')).status).toBe(404);
      await on({ listen: true, downloads: 'off' });
      const res = await get('y1', V1, 'listen');
      expect(res.body).toMatchObject({ type: 'video/mp4', url: expect.stringMatching(new RegExp(`^https://cdn\\.example/${V1}/play_.*token=`)) });
      expect((await get('y1', V2, 'listen')).status).toBe(404);
      expect((await get('y1', V1, 'download')).status).toBe(404);
      await on({ listen: false, downloads: 'video' });
      expect((await get('y1', V1, 'download')).body).toMatchObject({ kind: 'video', title: 'Youth night' });
      expect((await get('y1', V1, 'check')).body).toEqual({ ok: true });
      expect((await get('y1', V2, 'check')).status).toBe(404);
      expect((await get('y1', V1, 'listen')).status).toBe(404);
    });
    it('use the audio file once there is one, which only the job can register', async () => {
      Object.assign(process.env, {
        BUNNY_STORAGE_ZONE: 'zone', BUNNY_STORAGE_KEY: 'storage-key', BUNNY_AUDIO_HOSTNAME: 'audio.example',
        BUNNY_AUDIO_TOKEN_KEY: 'k', BUNNY_CDN_HOSTNAME: 'cdn.example',
      });
      expect((await call('cron/audio', { as: 'owner' })).status).toBe(404);
      process.env.CRON_SECRET = 'a-configured-secret-0123456789';
      expect((await call('cron/audio', { as: 'owner' })).status).toBe(401);
      const headers = { authorization: 'Bearer a-configured-secret-0123456789' };
      const { jobs, waiting } = (await call('cron/audio', { as: null, headers })).body;
      expect(waiting).toBe(4);
      expect(jobs[0]).toMatchObject({ guid: V1, source: expect.stringContaining('token=') });
      const register = () => call('cron/audio', { as: null, method: 'POST', headers, body: { guid: V1 } });
      expect((await register()).status).toBe(409);
      outside.files.set(`/zone/${jobs[0].path}`, Buffer.from('mp3 bytes'));
      expect((await register()).status).toBe(200);
      expect((await call('cron/audio', { as: null, headers })).body.waiting).toBe(3);
      await on({ listen: true });
      expect((await get('y1', V1, 'listen')).body).toMatchObject({ type: 'audio/mpeg', url: expect.stringMatching(/^https:\/\/audio\.example\/.*\.mp3\?token=/) });
    });
  });

  describe('the menu and the Android link', () => {
    it('offers only pages with something in them', async () => {
      expect((await call('nav', { as: 'y1' })).body).toEqual({ library: true, plans: false, browse: false, series: false, live: false, groups: false, ask: false, downloads: false });
      await post('admin/groupspaces', 'all', { id: YOUTH, leaders: [] });
      expect((await call('nav', { as: 'y1' })).body.groups).toBe(true);
      expect((await call('nav', { as: 'd1' })).body.groups).toBe(false);
    });
    it('names an app only when one is set', async () => {
      expect((await call('assetlinks', { as: null })).status).toBe(404);
      Object.assign(process.env, { ANDROID_APP_ID: 'org.example.app', ANDROID_CERT_SHA256: Array(32).fill('ab').join(':') });
      expect((await call('assetlinks', { as: null })).body[0].target.package_name).toBe('org.example.app');
      delete process.env.ANDROID_APP_ID;
    });
  });

  describe('playlists', () => {
    beforeEach(() => post('admin/groupspaces', 'all', { id: YOUTH, leaders: [] }));
    const mine = async (as) => (await call('playlists', { as })).body;

    it('hold what their owner may watch, in an order they choose', async () => {
      expect((await post('playlists', 'y1', { title: 'A', video: V2 })).status).toBe(404);
      const { id } = (await post('playlists', 'y1', { title: 'Mine', video: V1 })).body;
      await post('playlists', 'y1', { id, video: V3, on: true });
      await post('playlists', 'y1', { id, title: 'Better', videoIds: [V3, V1, V2] });
      const [list] = (await mine('y1')).mine;
      expect([list.title, list.videos.map((v) => v.guid), list.hidden]).toEqual(['Better', [V3, V1], 0]);
      expect((await call('playlists', { as: 'y1', query: { video: V1 } })).body.lists).toEqual([{ id, title: 'Better', has: true }]);
      // Somebody else's id opens nothing.
      expect((await post('playlists', 'd1', { id, title: 'Stolen' })).status).toBe(404);
      expect((await del('playlists', 'd1', { id })).status).toBe(404);
      expect((await del('playlists', 'y1', { id })).status).toBe(200);
      expect((await mine('y1')).mine).toEqual([]);
    });
    it('keep what their owner cannot see just now', async () => {
      const { id } = (await post('playlists', 'all', { title: 'Mine', video: V1 })).body;
      const { changePlaylist, playlistOf } = await import('../features/playlists');
      await changePlaylist('all@x.com', id, { videoIds: [V1, GONE] });
      expect((await mine('all')).mine[0].hidden).toBe(1);
      await post('playlists', 'all', { id, videoIds: [] });
      expect((await playlistOf('all@x.com', id)).videoIds).toEqual([GONE]);
    });
    it('have a favorites that makes itself', async () => {
      await post('playlists', 'y1', { id: 'favorites', video: V1, on: true });
      await post('playlists', 'y1', { id: 'favorites', video: V3, on: true });
      await post('playlists', 'y1', { id: 'favorites', video: V1, on: false });
      expect((await mine('y1')).mine.map((l) => [l.id, l.videos.map((v) => v.guid)])).toEqual([['favorites', [V3]]]);
    });
    it('shared with a group show each member only what they may watch, and no address', async () => {
      const { id } = (await post('playlists', 'y1', { title: 'Ours', video: V1 })).body;
      await post('playlists', 'y1', { id, video: V3, on: true });
      expect((await post('playlists', 'y1', { id, group: DECK })).status).toBe(404); // not their group
      await post('playlists', 'y1', { id, group: YOUTH });
      await addViewer(upstash.call, 'y2@x.com', [YOUTH]);
      const seen = await mine('y2');
      expect(seen.shared.map((l) => [l.title, l.videos.map((v) => v.guid)])).toEqual([['Ours', [V1, V3]]]);
      expect(JSON.stringify(seen)).not.toContain('@');
      expect((await call('groups', { as: 'y2', query: { id: YOUTH } })).body.group.playlists.map((l) => l.title)).toEqual(['Ours']);
      expect((await mine('d1')).shared).toEqual([]);
      // Closing the group's page takes the list back to its owner.
      await del('admin/groupspaces', 'all', { id: YOUTH });
      expect((await mine('y1')).mine[0].group).toBe(null);
    });
  });

  describe('suggestions', () => {
    it('come from what the viewer watched, among what they may watch, with a reason', async () => {
      expect((await call('picks', { as: 'd1' })).body.picks).toEqual([]);
      await post('admin/tags', 'all', { videoIds: [V2, V3, V1], add: { topics: ['Safety'] } });
      await post('watched', 'd1', { video: V2, slices: Array.from({ length: 20 }, (_, i) => i) });
      const { picks } = (await call('picks', { as: 'd1' })).body;
      expect(picks.map((p) => [p.guid, p.why])).toEqual([[V3, { kind: 'topics', name: 'Safety' }]]);
    });
  });

  describe('reading plans', () => {
    const make = async () => (await post('admin/plans', 'all', { title: 'John', description: '', days: 'John 3\nDay 2: John 4; Psalm 23\nJohn 5' })).body.plan;
    it('are read a day at a time, by each person for themselves', async () => {
      const plan = await make();
      expect(plan.days).toHaveLength(3);
      expect((await post('plans', 'y1', { id: plan.id, day: 0, done: true })).status).toBe(400); // not started
      await post('plans', 'y1', { id: plan.id, join: true });
      expect((await post('plans', 'y1', { id: plan.id, day: 0, done: true })).body.done).toEqual([0]);
      expect((await post('plans', 'y1', { id: plan.id, day: 7, done: true })).status).toBe(400);
      const view = (await call('plans', { as: 'y1', query: { id: plan.id } })).body.plan;
      expect([view.joined, view.next, view.behind]).toEqual([true, 1, 0]);
      expect((await call('plans', { as: 'd1' })).body.plans[0]).toMatchObject({ joined: false, done: 0, length: 3 });
    });
    it('point to recordings on the passage, among what the reader may watch', async () => {
      const plan = await make();
      const { renameVideo } = await portal();
      await renameVideo(V3, 'Born again: John 3:16');
      await renameVideo(V2, 'John 3 for the deck');
      const day = async (as, n) => (await call('plans', { as, query: { id: plan.id, day: String(n) } })).body.videos.map((v) => v.guid);
      expect(await day('y1', 0)).toEqual([V3]);
      expect(await day('y1', 2)).toEqual([]);
    });
    it('refuse a line with no passage in it', async () => {
      const res = await post('admin/plans', 'all', { title: 'X', days: 'John 3\nhello there' });
      expect([res.status, /line 2/.test(res.body.error)]).toEqual([400, true]);
    });
    it('are sent each morning to whoever asked, once', async () => {
      Object.assign(process.env, { CRON_SECRET: 's', RESEND_API_KEY: 'x', EMAIL_FROM: 'a@b.co', SHARE_FROM_EMAIL: 'a@b.co' });
      const plan = await make();
      await post('plans', 'y1', { id: plan.id, join: true });
      expect((await post('plans', 'y1', { remind: 'email' })).body.remind).toBe('email');
      const { sendReadings } = await import('../features/planRemind');
      expect((await sendReadings()).sent).toBe(1);
      expect((await sendReadings()).sent).toBe(0);
      expect(outside.sent[0].text).toContain('John 3');
      expect((await post('plans', 'y1', { remind: 'nonsense' })).body.remind).toBe('off');
    });
  });

  describe('watching together', () => {
    beforeEach(async () => {
      await post('admin/groupspaces', 'all', { id: YOUTH, leaders: [] });
      await addViewer(upstash.call, 'y2@x.com', [YOUTH]);
    });
    const room = async (as) => (await call('together', { as, query: { group: YOUTH, here: '1' } })).body.room;

    it('follows whoever leads, for the group and nobody else', async () => {
      expect(await room('y1')).toBe(null);
      expect((await post('together', 'd1', { group: YOUTH, video: V3 })).status).toBe(404);
      expect((await post('together', 'all', { group: YOUTH, video: V3 })).status).toBe(404); // staff, not in it
      await post('together', 'y1', { group: YOUTH, video: V3 });
      await post('together', 'y1', { group: YOUTH, playing: true, seconds: 100 });
      const seen = await room('y2');
      expect([seen.video, seen.leading, seen.playing, seen.mayTake]).toEqual([V3, false, true, false]);
      expect(seen.seconds).toBeGreaterThanOrEqual(100);
      expect(seen.seconds).toBeLessThan(103);
      expect((await post('together', 'y2', { group: YOUTH, playing: false, seconds: 5 })).status).toBe(409);
      expect((await post('together', 'y2', { group: YOUTH, video: V1 })).status).toBe(409);
      expect((await del('together', 'y2', { group: YOUTH })).status).toBe(403);
      expect((await del('together', 'y1', { group: YOUTH })).status).toBe(200);
      expect(await room('y2')).toBe(null);
    });
    it('can be taken over once the leader has gone quiet', async () => {
      const { lead, openRoom } = await import('../features/together');
      const opened = await openRoom(YOUTH, { video: V3, host: 'y1@x.com', hostName: 'Y' });
      await lead(YOUTH, opened, { playing: true, seconds: 50 }, Date.now() - 60000);
      const seen = await room('y2');
      expect([seen.playing, seen.mayTake]).toEqual([false, true]);
      expect((await post('together', 'y2', { group: YOUTH, take: true })).body.room.leading).toBe(true);
      expect((await post('together', 'y1', { group: YOUTH, playing: true, seconds: 1 })).status).toBe(409);
    });
    it('says nothing of a video a member may not watch', async () => {
      const { openRoom } = await import('../features/together');
      await openRoom(YOUTH, { video: V2, host: 'x@x.com', hostName: 'Lee' });
      expect(await room('y1')).toEqual({ hidden: true, hostName: 'Lee' });
    });
    it('has a chat of its own while it lasts', async () => {
      expect((await post('live-chat', 'y1', { group: YOUTH, text: 'Hi' })).status).toBe(404);
      await post('together', 'y1', { group: YOUTH, video: V3 });
      await post('live-chat', 'y1', { group: YOUTH, text: 'Hi' });
      expect((await call('live-chat', { as: 'y2', query: { group: YOUTH } })).body.messages.map((m) => m.text)).toEqual(['Hi']);
      expect((await call('live-chat', { as: 'd1', query: { group: YOUTH } })).status).toBe(404);
      await del('together', 'y1', { group: YOUTH });
      expect((await keys()).filter((key) => /together|livechat/.test(key))).toEqual([]);
    });
  });

  describe('signing up and checking in', () => {
    const event = async (more) =>
      (await post('admin/live', 'all', { title: 'Lunch', startsAt: day(0.01), location: 'The hall', signup: true, places: 1, groupIds: [], ...more })).body.event;

    it('gives places in order, and the next one to whoever waited', async () => {
      Object.assign(process.env, { RESEND_API_KEY: 'x', EMAIL_FROM: 'a@b.co', SHARE_FROM_EMAIL: 'a@b.co' });
      const { id } = await event();
      expect((await post('live', 'y1', { id, going: true })).body.signup).toEqual({ state: 'going', taken: 1, waiting: 0, places: 1 });
      expect((await post('live', 'd1', { id, going: true })).body.signup.state).toBe('waiting');
      await post('live', 'y1', { id, going: true }); // twice changes nothing
      expect((await post('live', 'y1', { id, going: false })).body.signup.state).toBe('none');
      expect(outside.sent.map((m) => String(m.to))).toEqual(['d1@x.com']);
      const [shown] = (await call('live', { as: 'd1' })).body.events;
      expect([shown.signup.state, shown.location, shown.embedUrl]).toEqual(['going', 'The hall', null]);
      expect(JSON.stringify(shown)).not.toContain('@');
    });
    it('is only for the people the event is for', async () => {
      const { id } = await event({ groupIds: [YOUTH] });
      expect((await post('live', 'd1', { id, going: true })).status).toBe(404);
      const { checkInCode } = await import('../features/signups');
      expect((await post('checkin', 'd1', { id, code: checkInCode(id) })).status).toBe(404);
    });
    it('checks in with the code from the poster, around the time, and not without', async () => {
      const { id } = await event();
      const { poster } = (await call('admin/signups', { as: 'all', query: { id } })).body;
      const code = new URL(poster).searchParams.get('code');
      expect((await post('checkin', 'y1', { id, code: 'x'.repeat(code.length) })).status).toBe(404);
      expect((await post('checkin', 'y1', { id })).status).toBe(404);
      expect((await post('checkin', 'y1', { id, code })).body.title).toBe('Lunch');
      const { people } = (await call('admin/signups', { as: 'all', query: { id } })).body;
      expect(people).toMatchObject([{ email: 'y1@x.com', state: 'came without signing up' }]);
      const later = await event({ startsAt: day(3) });
      const { checkInCode } = await import('../features/signups');
      expect((await post('checkin', 'y1', { id: later.id, code: checkInCode(later.id) })).status).toBe(409);
      await del('admin/live', 'all', { id });
      expect((await keys()).filter((key) => key.includes(`:${id}`))).toEqual([]);
    });
    it('sends the recording afterwards to those who came or signed up, once, if they may watch it', async () => {
      Object.assign(process.env, { RESEND_API_KEY: 'x', EMAIL_FROM: 'a@b.co', SHARE_FROM_EMAIL: 'a@b.co' });
      const { id } = await event({ places: '' });
      for (const as of ['y1', 'd1']) await post('live', as, { id, going: true });
      const over = { id, title: 'Lunch', startsAt: day(-1), endsAt: day(-0.9), location: 'The hall', signup: true, groupIds: [], recordingId: V1 };
      expect((await post('admin/live', 'all', over)).status).toBe(200);
      const { sendFollowUps } = await import('../features/liveFollow');
      outside.sent.length = 0;
      expect([await sendFollowUps(), await sendFollowUps()]).toEqual([1, 0]);
      expect(outside.sent.map((m) => String(m.to))).toEqual(['y1@x.com']);
      expect(outside.sent[0].text).toContain(V1);
    });
  });

  describe('questions and polls', () => {
    let id;
    beforeEach(async () => {
      id = (await post('admin/live', 'all', { title: 'E', startsAt: day(-0.01), embedUrl: 'https://youtu.be/abcdefghijk', groupIds: [YOUTH], questions: true })).body.event.id;
      await addViewer(upstash.call, 'y2@x.com', [YOUTH]);
    });
    const see = async (as) => (await call('live-ask', { as, query: { event: id } })).body;

    it('are voted on once each, and shown in that order', async () => {
      await post('live-ask', 'y1', { event: id, text: 'First?' });
      await post('live-ask', 'y1', { event: id, text: 'Second?', unnamed: true });
      const second = (await see('y2')).questions.find((q) => q.text === 'Second?');
      expect(second.name).toBe('');
      for (let i = 0; i < 2; i += 1) await post('live-ask', 'y2', { event: id, question: second.id, vote: true });
      const list = (await see('y2')).questions;
      expect(list.map((q) => [q.text, q.votes, q.voted, q.mine])).toEqual([['Second?', 1, true, false], ['First?', 0, false, false]]);
      expect(JSON.stringify(list)).not.toContain('@');
      expect((await call('live-ask', { as: 'd1', query: { event: id } })).status).toBe(404);
    });
    it('are run by whoever moderates', async () => {
      await post('live-ask', 'y1', { event: id, text: 'Rude' });
      const [q] = (await see('y1')).questions;
      expect((await post('live-ask', 'y2', { event: id, question: q.id, state: 'hidden' })).status).toBe(404);
      expect((await del('live-ask', 'y2', { event: id, question: q.id })).status).toBe(404);
      await post('admin/live', 'all', { id, title: 'E', startsAt: day(-0.01), embedUrl: 'https://youtu.be/abcdefghijk', groupIds: [], questions: true });
      expect((await see('mod')).host).toBe(true);
      await post('live-ask', 'mod', { event: id, question: q.id, state: 'hidden' });
      expect((await see('y2')).questions).toEqual([]);
      expect((await see('mod')).questions).toHaveLength(1);
      expect((await post('live-ask', 'y2', { event: id, question: q.id, vote: true })).status).toBe(404);
      await del('live-ask', 'y1', { event: id, question: q.id });
      expect((await see('mod')).questions).toEqual([]);
    });
    it('polls count one answer each, and say nothing until it is given', async () => {
      await post('admin/live', 'all', { id, title: 'E', startsAt: day(-0.01), embedUrl: 'https://youtu.be/abcdefghijk', groupIds: [], questions: true });
      expect((await post('live-ask', 'y1', { event: id, newPoll: { question: 'Q', options: ['a', 'b'] } })).status).toBe(404);
      await post('live-ask', 'mod', { event: id, newPoll: { question: 'Q', options: ['a', 'b'] } });
      const [poll] = (await see('y1')).polls;
      expect(poll.counts).toBe(null);
      await post('live-ask', 'y1', { event: id, poll: poll.id, option: 1 });
      await post('live-ask', 'y1', { event: id, poll: poll.id, option: 0 });
      expect((await see('y1')).polls[0]).toMatchObject({ answered: 1, counts: [0, 1] });
      expect((await post('live-ask', 'y2', { event: id, poll: poll.id, option: 5 })).status).toBe(400);
      await post('live-ask', 'mod', { event: id, poll: poll.id, open: false });
      expect((await post('live-ask', 'y2', { event: id, poll: poll.id, option: 0 })).status).toBe(409);
      expect((await see('y2')).polls[0].counts).toEqual([0, 1]);
    });
  });

  describe('getting videos ready', () => {
    const cues = Array.from({ length: 130 }, (_, i) => ({ start: i * 4, end: i * 4 + 4, text: `Line ${i} is about the sea` }));
    beforeEach(async () => {
      process.env.ANTHROPIC_API_KEY = 'k';
      await (await portal()).saveTranscriptCues(V3, null, cues);
    });

    it('drafts everything at once, and publishes only what is approved', async () => {
      outside.answers.push({
        title: 'Safe at sea', summary: 'How to be safe.', speaker: 'Sam Lee', topics: ['Safety'],
        chapters: [{ seconds: 0, label: 'Start' }, { seconds: 200, label: 'Middle' }, { seconds: 99999, label: 'Past the end' }],
        questions: ['What struck you?'],
      });
      const { draft } = (await post('admin/prepare', 'all', { video: V3, draft: true })).body;
      expect(draft.chapters).toBe('0:00 Start\n3:20 Middle');
      expect((await call('watch-extras', { as: 'y1', query: { video: V3 } })).body).toMatchObject({ title: 'Safety talk', speakers: [] });
      expect((await post('admin/prepare', 'all', { video: V3, save: { ...draft, chapters: 'nonsense' } })).status).toBe(400);
      expect((await post('admin/prepare', 'all', { video: V3, save: draft })).status).toBe(200);
      const seen = (await call('watch-extras', { as: 'y1', query: { video: V3 } })).body;
      expect(seen).toMatchObject({ title: 'Safe at sea', summary: 'How to be safe.', speakers: ['Sam Lee'], topics: ['Safety'] });
      expect(seen.handouts).toHaveLength(1);
      expect(await (await portal()).chaptersOf(V3)).toEqual([{ at: 0, label: 'Start' }, { at: 200, label: 'Middle' }]);
      expect((await call('admin/prepare', { as: 'all' })).body.videos.map((v) => v.guid)).not.toContain(V3);
    });
    it('puts nobody else’s words in place of what was left empty', async () => {
      await post('admin/summary', 'all', { video: V3, text: 'Kept' });
      await post('admin/prepare', 'all', { video: V3, save: { title: '', summary: '', speakers: [], topics: [], chapters: '', questions: '' } });
      expect((await call('watch-extras', { as: 'y1', query: { video: V3 } })).body).toMatchObject({ title: 'Safety talk', summary: 'Kept' });
    });

    const piece = (from, to) => ({ lines: cues.slice(from, to).map((_, i) => ({ n: i + 1, text: `Línea ${from + i}` })) });
    it('translates in pieces, keeps what is done, and shows nobody until it is read', async () => {
      outside.answers.push(piece(0, 100));
      const say = (body) => post('admin/captions', 'all', { video: V3, from: 'en', to: 'es', ...body });
      expect((await say()).body).toEqual({ done: 100, total: 130 });
      outside.answers.push({ lines: piece(100, 130).lines.slice(1) });
      expect((await say()).status).toBe(502); // one line short
      expect((await post('admin/captions', 'all', { video: V3, save: 'es' })).status).toBe(409);
      outside.answers.push(piece(100, 130));
      expect((await say()).body).toEqual({ done: 130, total: 130 });
      const { transcriptCues, transcriptLanguages } = await portal();
      expect((await transcriptLanguages(V3)).all).not.toContain('es');
      const saved = await post('admin/captions', 'all', { video: V3, save: 'es', edits: [{ index: 0, text: 'Corregida' }] });
      expect(saved.body).toEqual({ inPlayer: true });
      // The original stays the original, and keeps its words.
      expect(await transcriptLanguages(V3)).toMatchObject({ default: 'en', all: ['en', 'es'] });
      expect((await transcriptCues(V3))[0].text).toBe('Line 0 is about the sea');
      expect((await transcriptCues(V3, 'es')).slice(0, 2)).toMatchObject([{ start: 0, text: 'Corregida' }, { start: 4, text: 'Línea 1' }]);
      expect(outside.captions).toMatchObject([{ guid: V3, lang: 'es', label: 'Español' }]);
      expect(outside.captions[0].vtt).toContain('WEBVTT\n\n1\n00:00:00.000 --> 00:00:04.000\nCorregida\n');
      expect((await keys()).filter((key) => key.includes('caption_draft'))).toEqual([]);
    });
    it('sends a corrected transcript to the player', async () => {
      expect((await post('admin/captions', 'all', { video: V3, send: 'en' })).status).toBe(200);
      expect(outside.captions[0].vtt).toContain('Line 0 is about the sea');
    });
  });

  describe('recordings', () => {
    const INPUT = 'a'.repeat(32);
    const live = (more) => ({ title: 'Sunday', startsAt: day(-0.2), endsAt: day(-0.1), groupIds: [], record: true, ...more });
    const look = async () => (await post('admin/recordings', 'all', { look: true })).body.events;
    const recordingOf = async () => (await call('admin/live', { as: 'all' })).body.events[0].recordingId;

    it('come from Cloudflare into the library under the event’s name', async () => {
      Object.assign(process.env, { CLOUDFLARE_ACCOUNT_ID: 'acc', CLOUDFLARE_STREAM_TOKEN: 'cf' });
      await post('admin/live', 'all', live({ embedUrl: `https://customer-abc.cloudflarestream.com/${INPUT}/iframe` }));
      let ready = false;
      const asked = [];
      outside.hosts['api.cloudflare.com'] = (url, init) => {
        asked.push(`${init.method || 'GET'} ${url.pathname.split('/stream')[1]}`);
        expect(init.headers.authorization).toBe('Bearer cf');
        if (url.pathname.endsWith('/videos')) {
          return { result: [
            { uid: 'old', status: { state: 'ready' }, created: day(-7), duration: 9000 },
            { uid: 'short', status: { state: 'ready' }, created: day(-0.2), duration: 60 },
            { uid: 'whole', status: { state: 'ready' }, created: day(-0.19), duration: 4000, requireSignedURLs: true },
          ] };
        }
        if (url.pathname.endsWith('/token')) return { result: { token: 'signed' } };
        return { result: init.method === 'POST' || ready ? { default: { status: ready ? 'ready' : 'inprogress', url: 'https://customer-abc.cloudflarestream.com/whole/downloads/default.mp4' } } : {} };
      };
      expect(await look()).toEqual([{ title: 'Sunday', state: 'the service is making a file of it' }]);
      expect(asked).toContain('POST /whole/downloads');
      ready = true;
      expect(await look()).toEqual([{ title: 'Sunday', state: 'on its way' }]);
      expect(outside.fetched).toMatchObject([{ url: 'https://customer-abc.cloudflarestream.com/signed/downloads/default.mp4' }]);
      await look(); // does not fetch it again
      expect(outside.fetched).toHaveLength(1);
      const made = outside.videos.at(-1);
      expect(made.title).toBe('Sunday');
      expect(await recordingOf()).toBe(null);
      made.status = 4;
      await look();
      expect(await recordingOf()).toBe(made.guid);
    });
    it('of a stream from this library are there already', async () => {
      await post('admin/live', 'all', live({ embedUrl: `https://iframe.mediadelivery.net/embed/1/${V3}` }));
      expect(await look()).toEqual([{ title: 'Sunday', state: 'found' }]);
      expect(await recordingOf()).toBe(V3);
    });
    it('are never fetched for an event limited to a group, or from a service not set up', async () => {
      await post('admin/live', 'all', live({ embedUrl: 'https://vimeo.com/123456789', groupIds: [YOUTH] }));
      expect(await look()).toEqual([]);
      await post('admin/live', 'all', live({ embedUrl: 'https://vimeo.com/123456789' }));
      expect(await look()).toEqual([{ title: 'Sunday', state: 'this service is not set up for it' }]);
      expect(outside.fetched).toEqual([]);
    });
    it('can be brought in from an address, but only an ordinary one', async () => {
      for (const url of ['http://x.com/a.mp4', 'https://localhost/a', 'file:///etc/passwd', 'https://u:p@x.com/a', '']) {
        expect((await post('admin/recordings', 'all', { url, title: 'T' })).status, url).toBe(400);
      }
      await post('admin/recordings', 'all', { url: 'https://files.example.com/a.mp4', title: 'From a link' });
      outside.videos.at(-1).status = 4;
      const [item] = (await call('admin/recordings', { as: 'all' })).body.imports;
      expect([item.title, item.state, item.guid]).toEqual(['From a link', 'done', outside.videos.at(-1).guid]);
    });
    it('one that cannot be looked at does not hold up the rest', async () => {
      await post('admin/recordings', 'all', { url: 'https://files.example.com/a.mp4', title: 'Breaks' });
      outside.videos.at(-1).guid = 'not-an-id';
      await post('admin/recordings', 'all', { url: 'https://files.example.com/b.mp4', title: 'Fine' });
      outside.videos.at(-1).status = 4;
      const { imports } = (await call('admin/recordings', { as: 'all' })).body;
      expect(Object.fromEntries(imports.map((i) => [i.title, i.state]))).toMatchObject({ Fine: 'done', Breaks: expect.not.stringMatching('done') });
    });
  });

  describe('several portals', () => {
    const SECRET = 'p'.repeat(40);
    const HERE = 'https://portal.example';
    beforeEach(() => Object.assign(process.env, { PEER_SECRET: SECRET, PEER_PORTALS: `Other|https://other.example, Here|${HERE}` }));
    const send = async (payload, { to = HERE, now, change = (r) => r } = {}) => {
      const { sealed } = await import('../features/peers');
      const { headers, body } = change(sealed(to, payload, now));
      return call('peer', { as: null, method: 'POST', body: JSON.parse(body), headers });
    };
    const hello = { action: 'hello', body: {}, actor: 'owner@x.com' };

    it('answer one another, for someone who is an owner in both', async () => {
      expect((await send(hello)).body).toMatchObject({ ok: true });
      for (const actor of ['all@x.com', 'y1@x.com', 'nobody@x.com', '', undefined]) {
        for (const action of ['hello', 'people', 'add', 'link']) expect((await send({ ...hello, action, actor })).body.ok, `${actor} ${action}`).toBe(false);
      }
      expect((await send({ ...hello, action: 'constructor' })).body.ok).toBe(false);
    });
    it('refuse anything not signed for them, just now, for the first time', async () => {
      const bad = [
        { to: 'https://other.example' },
        { now: Date.now() - 6 * 60000 },
        { now: Date.now() + 6 * 60000 },
        { change: (r) => ({ ...r, headers: { ...r.headers, 'x-peer-signature': r.headers['x-peer-signature'].replace(/^./, (c) => (c === 'A' ? 'B' : 'A')) } }) },
        { change: (r) => ({ ...r, headers: {} }) },
        { change: (r) => ({ ...r, body: r.body.replace('owner@x.com', 'other@x.com') }) },
      ];
      for (const options of bad) expect((await send(hello, options)).status).toBe(404);
      let kept;
      await send(hello, { change: (r) => (kept = r) });
      expect((await send(hello, { change: () => kept })).status).toBe(404); // the same one twice
      process.env.PEER_SECRET = 'short';
      expect((await send(hello)).status).toBe(404);
      process.env.PEER_SECRET = SECRET;
      expect((await call('peer', { as: 'owner', method: 'GET' })).status).toBe(404);
    });
    it('show people together, and add and remove plain viewers only', async () => {
      const ask = (action, body) => send({ action, body, actor: 'owner@x.com' });
      expect((await ask('add', { emails: ['New@x.com', 'not an address', 'y1@x.com'] })).body.added).toBe(1);
      expect((await ask('people')).body.people.map((p) => p.email)).toEqual(expect.arrayContaining(['new@x.com', 'y1@x.com']));
      await post('my-notes', 'y1', { video: V3, at: 1, text: 'Mine' });
      expect((await ask('remove', { email: 'y1@x.com' })).body.ok).toBe(true);
      expect((await call('series', { as: 'y1' })).status).toBe(403);
      expect((await keys()).filter((key) => key.includes('mynotes'))).toEqual([]);
      for (const email of ['owner@x.com', 'mod@x.com', '']) expect((await ask('remove', { email })).body.ok, email).toBe(false);
      expect((await ask('activity')).body.entries.map((e) => e.action)).toContain('viewer.remove');
    });
    it('copy a video with what goes with it, to the ones chosen', async () => {
      process.env.BUNNY_CDN_HOSTNAME = 'cdn.example.net';
      const sent = [];
      outside.hosts['cdn.example.net'] = () => new Response('', { status: 200 });
      outside.hosts['other.example'] = (url, init) => {
        sent.push(JSON.parse(JSON.parse(init.body).payload));
        return { ok: true };
      };
      await post('admin/summary', 'all', { video: V3, text: 'About it' });
      await (await portal()).saveChapters(V3, [{ at: 0, label: 'Start' }]);
      const { results } = (await post('admin/portals', 'owner', { copy: [V3], from: 'here', to: ['other.example', 'nowhere.example'] })).body;
      expect(results).toEqual([{ portal: 'Other', what: 'Safety talk', ok: true, error: '' }]);
      expect(sent[0]).toMatchObject({ action: 'take', actor: 'owner@x.com', body: { title: 'Safety talk', details: { summary: 'About it', chapters: [{ at: 0, label: 'Start' }] } } });
      expect(sent[0].body.url).toMatch(/^https:\/\/cdn\.example\.net\//);
      // And the receiving end of the same request.
      expect((await send(sent[0])).body.error).toMatch(/same bunny.net library/);
      await send({ ...sent[0], body: { ...sent[0].body, mark: 'another' } });
      outside.videos.at(-1).status = 4;
      await call('admin/recordings', { as: 'all' });
      const copy = outside.videos.at(-1);
      expect(copy.title).toBe('Safety talk');
      expect(await (await portal()).chaptersOf(copy.guid)).toEqual([{ at: 0, label: 'Start' }]);
      expect((await post('admin/portals', 'all', { copy: [V3], from: 'here', to: ['other.example'] })).status).toBe(403);
    });
    it('say so when one does not answer, and show the rest', async () => {
      outside.hosts['other.example'] = () => new Response('{}', { status: 404 });
      const { portals } = (await call('admin/portals', { as: 'owner', query: { show: 'videos' } })).body;
      expect(portals.map((p) => [p.id, p.ok])).toEqual([['here', true], ['other.example', false]]);
      expect(portals[0].videos).toHaveLength(4);
      delete process.env.PEER_SECRET;
      expect((await call('admin/portals', { as: 'owner' })).body).toEqual({ portals: [], off: true });
      expect((await call('admin/tools', { as: 'owner' })).body.sections).not.toContain('portals');
    });
  });

  describe('what goes with a video or a person', () => {
    it('a deleted video leaves every list', async () => {
      await post('admin/series', 'all', { title: 'S', videoIds: [V1, V3] });
      await post('admin/required', 'all', { title: 'R', groupIds: [YOUTH], videoIds: [V3] });
      await post('watched', 'y1', { video: V3, slices: [0] });
      const { forgetVideoFeatures } = await import('../features/cleanup');
      await forgetVideoFeatures(V3);
      expect((await call('admin/series', { as: 'all' })).body.series[0].videoIds).toEqual([V1]);
      expect((await call('admin/required', { as: 'all' })).body.required).toEqual([]);
      expect((await keys()).filter((key) => key.includes('retention'))).toEqual([]);
    });

    it('and its tags, handouts, quiz and summary go too', async () => {
      await post('admin/tags', 'all', { videoIds: [V3], add: { topics: ['Safety'] } });
      await post('admin/handouts', 'all', { video: V3, kind: 'questions', title: 'Q', text: 'Why?' });
      await post('admin/summary', 'all', { video: V3, text: 'About safety' });
      await (await import('../features/cleanup')).forgetVideoFeatures(V3);
      for (const name of ['video_tags', 'handouts', 'summaries']) expect(await upstash.call('HLEN', `${PREFIX}${name}`), name).toBe(0);
    });

    it('a removed viewer takes their notes, record and email choice with them', async () => {
      await post('my-notes', 'y1', { video: V3, at: 1, text: 'Mine' });
      await post('watched', 'y1', { video: V3, slices: [0] });
      await (await import('../features/digestStore')).digestSet('y1@x.com', true);
      const { forgetViewerData } = await import('../viewerData');
      await forgetViewerData('y1@x.com');
      expect((await keys()).filter((key) => /mynotes|watched/.test(key))).toEqual([]);
      expect(await (await import('../features/digestStore')).digestOn('y1@x.com')).toBe(false);
    });

    it('and so do their posts, messages, quiz results, certificates and language', async () => {
      await post('admin/groupspaces', 'all', { id: YOUTH, leaders: ['y1@x.com'] });
      await post('groups', 'y1', { id: YOUTH, text: 'Mine' });
      await post('language', 'y1', { language: 'fr' });
      const list = (await post('playlists', 'y1', { title: 'Mine', video: V3 })).body.id;
      await post('playlists', 'y1', { id: list, group: YOUTH });
      const plan = (await post('admin/plans', 'all', { title: 'P', days: 'John 3' })).body.plan;
      await post('plans', 'y1', { id: plan.id, join: true });
      await post('plans', 'y1', { remind: 'push' });
      await post('together', 'y1', { group: YOUTH, video: V3 });
      const live = { title: 'E', startsAt: day(-0.01), embedUrl: 'https://youtu.be/abcdefghijk', groupIds: [], chat: true, questions: true, signup: true };
      const { id } = (await post('admin/live', 'all', live)).body.event;
      await post('live', 'y1', { id, going: true });
      await (await import('../features/signups')).checkIn(id, 'y1@x.com');
      await post('live-ask', 'y1', { event: id, text: 'Mine' });
      await post('live-chat', 'y1', { event: id, text: 'Mine' });
      await post('live', 'y1', { id, remind: true });
      const courses = await import('../features/courses');
      await courses.recordResult('y1@x.com', 's1', V1, { score: 1, total: 1, passed: true });
      await courses.giveCertificate({ email: 'y1@x.com', name: 'Y', seriesId: 's1', title: 'T' });
      await (await import('../viewerData')).forgetViewerData('y1@x.com');
      const left = [];
      for (const key of await keys()) {
        if (/groupspaces|playlists|plan_|together|signups|attended|live_questions|live_votes|groupposts|display_names|languages|livechat|live_remind|course_results|certificates/.test(key)) {
          const type = await upstash.call('TYPE', key);
          const value = await upstash.call(...(type === 'hash' ? ['HGETALL', key] : type === 'set' ? ['SMEMBERS', key] : type === 'zset' ? ['ZRANGE', key, '0', '-1'] : type === 'string' ? ['GET', key] : ['LRANGE', key, '0', '-1']));
          if (/y1@x\.com/.test(JSON.stringify(value))) left.push(key);
        }
      }
      expect(left).toEqual([]);
    });
  });
});
