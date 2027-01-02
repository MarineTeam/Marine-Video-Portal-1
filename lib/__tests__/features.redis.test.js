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
    ]) delete process.env[name];
  });

  const VIEWER = [
    'search-moments', 'series', 'my-notes', 'watched', 'required', 'live', 'digest', 'comment-report',
    'watch-extras', 'handouts', 'browse', 'course', 'groups', 'live-chat', 'language', 'ask', 'media', 'nav',
  ];
  const ADMIN = [
    'tools', 'series', 'required', 'live', 'comments', 'transcript', 'dropoff', 'export', 'backup',
    'handouts', 'handout-part', 'tags', 'courses', 'groupspaces', 'listening', 'summary', 'backup-store',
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
        sections: expect.toSatisfy((list) => [...list].sort().join() === 'comments,dropoff,handouts,summaries,transcripts'),
        exports: [],
      });
      const pick = (await call('admin/tools', { as: 'scoped', query: { pick: '1' } })).body;
      expect(pick.videos.map((v) => v.guid).sort()).toEqual([V1, V3]);
      for (const name of ['series', 'required', 'live', 'backup', 'tags', 'courses', 'groupspaces', 'listening', 'backup-store']) {
        expect((await call(`admin/${name}`, { as: 'scoped' })).status, name).toBe(403);
      }
      for (const type of ['viewers', 'shares', 'activity', 'audit']) {
        expect((await call('admin/export', { as: 'scoped', query: { type } })).status, type).toBe(403);
      }
      for (const name of ['transcript', 'dropoff', 'handouts', 'summary']) {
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
      expect((await call('nav', { as: 'y1' })).body).toEqual({ browse: false, series: false, live: false, groups: false, ask: false, downloads: false });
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
      const live = { title: 'E', startsAt: day(-0.01), embedUrl: 'https://youtu.be/abcdefghijk', groupIds: [], chat: true };
      const { id } = (await post('admin/live', 'all', live)).body.event;
      await post('live-chat', 'y1', { event: id, text: 'Mine' });
      await post('live', 'y1', { id, remind: true });
      const courses = await import('../features/courses');
      await courses.recordResult('y1@x.com', 's1', V1, { score: 1, total: 1, passed: true });
      await courses.giveCertificate({ email: 'y1@x.com', name: 'Y', seriesId: 's1', title: 'T' });
      await (await import('../viewerData')).forgetViewerData('y1@x.com');
      const left = [];
      for (const key of await keys()) {
        if (/groupspaces|groupposts|display_names|languages|livechat|live_remind|course_results|certificates/.test(key)) {
          const type = await upstash.call('TYPE', key);
          const value = await upstash.call(...(type === 'hash' ? ['HGETALL', key] : type === 'set' ? ['SMEMBERS', key] : ['LRANGE', key, '0', '-1']));
          if (/y1@x\.com/.test(JSON.stringify(value))) left.push(key);
        }
      }
      expect(left).toEqual([]);
    });
  });
});
