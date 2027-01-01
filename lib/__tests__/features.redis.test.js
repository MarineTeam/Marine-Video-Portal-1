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
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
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

async function call(name, { as, method = 'GET', query = {}, body, headers = {} } = {}) {
  if (as !== undefined) state.email = as ? `${as}@x.com` : null;
  const handler = (await import(path.join(process.cwd(), 'pages/api', `${name}.js`))).default;
  const out = { status: 200, body: undefined, headers: {} };
  const res = {
    headersSent: false,
    status: (code) => ((out.status = code), res),
    json: (payload) => ((out.body = payload), (res.headersSent = true), res),
    send: (payload) => ((out.body = payload), (res.headersSent = true), res),
    setHeader: (key, value) => ((out.headers[key.toLowerCase()] = value), res),
    end: () => ((res.headersSent = true), res),
  };
  await handler({ method, query, body: body ?? {}, headers: { host: 'portal.example', ...headers }, cookies: {}, socket: {} }, res);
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
    for (const name of ['CRON_SECRET', 'RESEND_API_KEY', 'EMAIL_FROM', 'SHARE_FROM_EMAIL']) delete process.env[name];
  });

  const VIEWER = ['search-moments', 'series', 'my-notes', 'watched', 'required', 'live', 'digest', 'comment-report'];
  const ADMIN = ['tools', 'series', 'required', 'live', 'comments', 'transcript', 'dropoff', 'export', 'backup'].map(
    (name) => `admin/${name}`
  );

  describe('who gets in', () => {
    it('is asked of every route built on lib/portal.js', () => {
      const dir = path.join(process.cwd(), 'pages/api');
      const found = fs
        .readdirSync(dir, { recursive: true })
        .filter((file) => file.endsWith('.js') && /lib\/portal['"]/.test(fs.readFileSync(path.join(dir, file), 'utf8')))
        .map((file) => file.replace(/\.js$/, ''));
      // Two more have gates of their own, tested below and with the comments.
      const elsewhere = ['cron/digest', 'unsubscribe', 'comments'];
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
        sections: ['comments', 'transcripts', 'dropoff'],
        exports: [],
      });
      const pick = (await call('admin/tools', { as: 'scoped', query: { pick: '1' } })).body;
      expect(pick.videos.map((v) => v.guid).sort()).toEqual([V1, V3]);
      for (const name of ['series', 'required', 'live', 'backup']) {
        expect((await call(`admin/${name}`, { as: 'scoped' })).status, name).toBe(403);
      }
      for (const type of ['viewers', 'shares', 'activity', 'audit']) {
        expect((await call('admin/export', { as: 'scoped', query: { type } })).status, type).toBe(403);
      }
      for (const name of ['transcript', 'dropoff']) {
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
    const run = () => call('cron/digest', { as: null, headers: { authorization: `Bearer ${secret}` } });

    it('is not offered until it can be sent, and its job does not exist', async () => {
      expect((await call('digest', { as: 'y1' })).body).toEqual({ available: false, on: false });
      expect((await post('digest', 'y1', { on: true })).status).toBe(409);
      expect((await run()).status).toBe(404);
      process.env.CRON_SECRET = secret;
      expect((await run()).body.skipped).toBeTruthy();
      expect((await call('cron/digest', { as: 'owner' })).status).toBe(401);
    });

    it('goes once a week to those who asked, naming only what they can watch', async () => {
      configure();
      expect((await post('digest', 'y1', { on: true })).body).toEqual({ on: true });
      await post('digest', 'd1', { on: true });
      expect((await run()).body).toMatchObject({ ok: true, sent: 2, failed: 0 });
      expect((await run()).body).toMatchObject({ sent: 0 });
      const mail = outside.sent.find((m) => JSON.stringify(m.to).includes('y1@x.com'));
      expect(mail.text).toContain('Youth night');
      expect(mail.text).not.toContain('Deck drill');
      expect(mail.headers['List-Unsubscribe-Post']).toBe('List-Unsubscribe=One-Click');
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

    it('a removed viewer takes their notes, record and email choice with them', async () => {
      await post('my-notes', 'y1', { video: V3, at: 1, text: 'Mine' });
      await post('watched', 'y1', { video: V3, slices: [0] });
      await (await import('../features/digestStore')).digestSet('y1@x.com', true);
      const { forgetViewerData } = await import('../viewerData');
      await forgetViewerData('y1@x.com');
      expect((await keys()).filter((key) => /mynotes|watched/.test(key))).toEqual([]);
      expect(await (await import('../features/digestStore')).digestOn('y1@x.com')).toBe(false);
    });
  });
});
