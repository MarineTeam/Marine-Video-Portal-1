// Publishing, prayer, sermon notes, the rota, following up, meaning, voices,
// clips, children and giving, through their real routes as features.redis.test.js
// does, whose world this shares. Here the sign-in client is what is stood in
// for, and not lib/auth0.js, because children's mode lives in lib/auth0.js.
import { readFileSync } from 'node:fs';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { shouldSkip } from './helpers/localRedis';
import { caller } from './helpers/routes';
import { startUpstash } from './helpers/upstash';
import { fakeOutside } from './helpers/outside';
import { addGroup, addStaff, addViewer, DECK, ENV, EVERYTHING, MODERATE, PREFIX, YOUTH } from './helpers/portalWorld';

const guid = (n) => `00000000-0000-4000-8000-00000000000${n}`;
const [V1, V2, V3] = [1, 2, 3].map(guid);

const state = vi.hoisted(() => ({ email: null, sid: 'a' }));
vi.mock('@auth0/nextjs-auth0/server', () => ({
  Auth0Client: class {
    async getSession() {
      if (!state.email) return null;
      return { user: { email: state.email, name: `Person ${state.email[0]}`, email_verified: true }, internal: { sid: state.sid, createdAt: 1 } };
    }
    async middleware() {
      return 'passed on';
    }
  },
}));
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
const call = caller(state);
const get = (name, as, query) => call(name, { as, query });
const post = (name, as, body) => call(name, { as, method: 'POST', body });
const del = (name, as, query) => call(name, { as, method: 'DELETE', query });
const STORAGE = { BUNNY_STORAGE_ZONE: 'zone', BUNNY_STORAGE_KEY: 'storage-key', BUNNY_AUDIO_HOSTNAME: 'audio.example', BUNNY_AUDIO_TOKEN_KEY: 'audio-key', CRON_SECRET: 'cron-secret-0123456789' };
const OPTIONAL = [...Object.keys(STORAGE), 'VOYAGE_API_KEY', 'STRIPE_SECRET_KEY', 'RESEND_API_KEY', 'ANTHROPIC_API_KEY'];

describe.skipIf(shouldSkip)('the newer features', () => {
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
    for (const name of OPTIONAL) delete process.env[name];
    outside?.restore();
    outside = fakeOutside({
      videos: [video(V1, 'Youth night', day(-2)), video(V2, 'Deck drill', day(-3)), video(V3, 'Safety talk', day(-40))],
    });
    await upstash.call('FLUSHALL');
    state.sid = 'a';
    (await import('../features/kidMode')).forgetWhatIsKnown();
    await addGroup(upstash.call, YOUTH, 'Youth', [V1, V3]);
    await addGroup(upstash.call, DECK, 'Deck', [V2, V3]);
    await addViewer(upstash.call, 'y1@x.com', [YOUTH]);
    await addViewer(upstash.call, 'y2@x.com', [YOUTH]);
    await addViewer(upstash.call, 'd1@x.com', [DECK]);
    await addStaff(upstash.call, 'all@x.com', EVERYTHING);
    await addStaff(upstash.call, 'scoped@x.com', EVERYTHING, [YOUTH]);
    await addStaff(upstash.call, 'mod@x.com', MODERATE);
  });
  const say = async (id, lines) => {
    const { saveTranscriptCues } = await import('../portal');
    await saveTranscriptCues(id, null, lines.map(([start, text]) => ({ start, end: start + 5, text })));
  };
  const seen = async (as, id) => (await get('watch-extras', as, { video: id })).status;

  describe('publishing', () => {
    it('hides what arrives while it is on from viewers, and not from staff', async () => {
      await post('admin/publishing', 'all', { on: true });
      outside.videos.push(video(guid(5), 'Just arrived', day(0)));
      await addGroup(upstash.call, YOUTH, 'Youth', [V1, V3, guid(5)]);
      expect([await seen('y1', guid(5)), await seen('all', guid(5)), await seen('y1', V1)]).toEqual([404, 200, 200]);
      expect((await get('admin/publishing', 'all')).body.waiting.map((v) => v.guid)).toEqual([guid(5)]);
      // Turning it off publishes nothing.
      await post('admin/publishing', 'all', { on: false });
      expect(await seen('y1', guid(5))).toBe(404);
      await post('admin/publishing', 'all', { video: guid(5), groups: [] });
      expect(await seen('y1', guid(5))).toBe(200);
    });
    it('opens a video to the groups chosen and nobody else', async () => {
      expect((await post('admin/publishing', 'all', { video: V3, groups: [DECK] })).status).toBe(200);
      expect([await seen('y1', V3), await seen('d1', V3)]).toEqual([404, 200]);
      expect((await post('admin/publishing', 'all', { video: V3, groups: ['gone'] })).status).toBe(400);
      await post('admin/publishing', 'all', { video: V3, hide: true });
      expect(await seen('d1', V3)).toBe(404);
    });
    it('hides everything when it cannot be read, and never announces what was hidden', async () => {
      const { decide, mayAnnounce, parseReview, UNREADABLE } = await import('../features/reviewRules');
      expect(decide(UNREADABLE, { guid: V1 }, [YOUTH])).toBe(false);
      const review = parseReview({ [V1]: JSON.stringify({ state: 'all' }), [V2]: JSON.stringify({ state: 'hidden' }) });
      expect([V1, V2, V3].map((id) => mayAnnounce(review, { guid: id, dateUploaded: day(0) }))).toEqual([false, false, true]);
    });
    it('keeps a group event’s recording to that group', async () => {
      const { limitRecording } = await import('../features/review');
      await limitRecording(V3, [YOUTH]);
      expect([await seen('y1', V3), await seen('d1', V3)]).toEqual([200, 404]);
      await post('admin/publishing', 'all', { video: V3, groups: [DECK] });
      await limitRecording(V3, [YOUTH]); // does not undo what somebody decided
      expect(await seen('d1', V3)).toBe(200);
    });
  });

  describe('the prayer wall', () => {
    const list = async (as) => (await get('prayer', as)).body.prayers;
    beforeEach(() => post('admin/prayer', 'mod', { on: true }));

    it('does not exist until it is opened', async () => {
      await post('admin/prayer', 'mod', { on: false });
      expect((await get('prayer', 'y1')).body).toEqual({ on: false });
      expect((await post('prayer', 'y1', { text: 'Please' })).status).toBe(404);
    });
    it('shows a group’s requests to the group, and no name when none was wanted', async () => {
      await post('prayer', 'y1', { text: 'For my exam', group: YOUTH, anon: true });
      await post('prayer', 'd1', { text: 'For rain' });
      expect((await list('y2')).map((p) => p.text)).toEqual(['For rain', 'For my exam']);
      expect((await list('d1')).map((p) => p.text)).toEqual(['For rain']);
      expect((await list('mod')).find((p) => p.group).name).toBe('');
      expect(JSON.stringify([await list('y2'), await list('mod')])).not.toContain('@');
      expect((await post('prayer', 'y1', { text: 'x', group: DECK })).status).toBe(400);
      const { id } = (await list('y1')).find((p) => p.group);
      for (const body of [{ id, prayed: true }, { id, report: true }, { id, answer: 'Yes' }]) expect((await post('prayer', 'd1', body)).status).toBe(404);
      // A moderator limited to some groups moderates none of it.
      expect((await get('prayer', 'scoped')).body.moderator).toBe(false);
    });
    it('counts who prayed, and lets only the person who asked answer or delete', async () => {
      await post('prayer', 'y1', { text: 'For work' });
      const [{ id }] = await list('y1');
      await post('prayer', 'y2', { id, prayed: true });
      await post('prayer', 'y2', { id, prayed: true });
      expect(await list('y2')).toMatchObject([{ count: 1, prayed: true, mine: false }]);
      expect((await post('prayer', 'y2', { id, answer: 'No' })).status).toBe(403);
      expect((await del('prayer', 'y2', { id })).status).toBe(403);
      await post('prayer', 'y1', { id, answer: 'I start on Monday' });
      expect((await list('d1'))[0].answer).toBe('I start on Monday');
      await post('prayer', 'd1', { id, report: true });
      expect((await list('mod'))[0].reported).toBe(true);
      expect((await list('y1'))[0]).not.toHaveProperty('reported');
      expect((await del('prayer', 'mod', { id })).status).toBe(200);
      expect(await list('y1')).toEqual([]);
    });
  });

  describe('sermon notes', () => {
    it('never send the words with the gaps, and keep what each person wrote', async () => {
      await post('admin/outlines', 'scoped', { video: V3, text: '# Grace\nBy [[grace]] you are [[saved]]' });
      const first = (await get('outline', 'y1', { video: V3 })).body;
      expect(JSON.stringify(first)).not.toMatch(/saved/);
      await post('outline', 'y1', { video: V3, answers: ['grace', 'saved'], extra: 'Mine' });
      await post('admin/outlines', 'all', { video: V3, text: 'A new line [[hope]]\nBy [[grace]] you are [[saved]]' });
      expect((await get('outline', 'y1', { video: V3 })).body.outline).toMatchObject({ answers: ['', 'grace', 'saved'], extra: 'Mine' });
      expect((await get('outline', 'd1', { video: V3 })).body.outline.answers).toEqual(['', '', '']);
      expect((await get('outline', 'd1', { video: V3, words: '1' })).body.words).toEqual(['hope', 'grace', 'saved']);
    });
    it('are refused with a gap left open, and for a video out of reach', async () => {
      expect((await post('admin/outlines', 'all', { video: V3, text: 'By [[grace' })).status).toBe(400);
      await post('admin/outlines', 'all', { video: V2, text: 'x [[y]]' });
      expect((await get('outline', 'y1', { video: V2 })).status).toBe(404);
      expect((await post('admin/outlines', 'scoped', { video: V2, text: 'z' })).status).toBe(404);
    });
  });

  describe('the rota', () => {
    const setUp = async () => {
      const { id } = (await post('admin/live', 'all', { title: 'Sunday', startsAt: day(2), location: 'Hall', groupIds: [] })).body.event;
      await post('admin/rota', 'all', { event: id, roles: [{ name: 'Sound', need: 1 }, { name: 'Welcome', need: 2 }] });
      const { roles } = (await get('admin/rota', 'all', { event: id })).body;
      return { event: id, sound: roles[0].id, welcome: roles[1].id };
    };
    it('asks, and is answered by the person asked only', async () => {
      const { event, sound } = await setUp();
      expect((await post('admin/rota', 'all', { event, role: sound, email: 'nobody@x.com' })).status).toBe(400);
      await post('admin/rota', 'all', { event, role: sound, email: 'y1@x.com' });
      expect((await post('admin/rota', 'all', { event, role: sound, email: 'y1@x.com' })).status).toBe(409);
      expect((await get('serving', 'y1')).body.mine).toMatchObject([{ state: 'asked', role: { name: 'Sound' } }]);
      expect((await post('serving', 'y2', { event, role: sound, answer: 'yes' })).status).toBe(404);
      await post('serving', 'y1', { event, role: sound, answer: 'yes' });
      expect((await get('admin/rota', 'all')).body.events[0].short).toBe(2);
      expect((await get('nav', 'y1')).body.serving).toBe(true);
    });
    it('lets a place go to one other person who does that', async () => {
      const { event, sound, welcome } = await setUp();
      for (const who of ['y1', 'y2', 'd1']) {
        for (const role of [sound, welcome]) await post('admin/rota', 'all', { event, role, email: `${who}@x.com` });
      }
      await post('serving', 'y1', { event, role: sound, answer: 'yes' });
      await post('serving', 'y1', { event, role: sound, swap: true });
      for (const who of ['y2', 'd1']) expect((await post('serving', who, { event, role: sound, take: true })).status).toBe(403);
      // They have said yes to it at another event.
      const other = await setUp();
      for (const who of ['y2', 'd1']) {
        await post('admin/rota', 'all', { event: other.event, role: other.sound, email: `${who}@x.com` });
        await post('serving', who, { event: other.event, role: other.sound, answer: 'yes' });
        await post('serving', who, { event, role: sound, answer: 'no' });
      }
      expect((await get('serving', 'y2')).body.open).toHaveLength(1);
      const taken = [await post('serving', 'y2', { event, role: sound, take: true }), await post('serving', 'd1', { event, role: sound, take: true })];
      expect(taken.map((r) => r.status)).toEqual([200, 409]);
      const { people } = (await get('admin/rota', 'all', { event })).body;
      expect(people.filter((p) => p.role === sound && p.state === 'yes').map((p) => p.email)).toEqual(['y2@x.com']);
      expect(JSON.stringify((await get('serving', 'y2')).body)).not.toContain('@');
    });
    it('reminds once, and not whoever said no', async () => {
      Object.assign(process.env, { RESEND_API_KEY: 'x', EMAIL_FROM: 'a@b.co', SHARE_FROM_EMAIL: 'a@b.co' });
      const { event, sound, welcome } = await setUp();
      await post('admin/rota', 'all', { event, role: sound, email: 'y1@x.com' });
      await post('admin/rota', 'all', { event, role: welcome, email: 'y2@x.com' });
      await post('serving', 'y2', { event, role: welcome, answer: 'no' });
      outside.sent.length = 0;
      const { sendRotaReminders } = await import('../features/rota');
      expect([await sendRotaReminders(), await sendRotaReminders()]).toEqual([1, 0]);
      expect(outside.sent.map((m) => String(m.to))).toEqual(['y1@x.com']);
    });
  });

  describe('following up', () => {
    beforeEach(async () => {
      await post('admin/groupspaces', 'all', { id: YOUTH, leaders: ['y1@x.com'] });
      await get('groups', 'y2', { id: YOUTH }); // has a name from now on
    });
    const later = (days) => Date.now() + days * 86400000;

    it('is an owner’s to turn on, and everyone is told that it is', async () => {
      expect((await get('follow-up', 'y2')).body).toEqual({ on: false });
      expect((await post('admin/followup', 'all', { on: true })).status).toBe(403);
      expect((await get('follow-up', 'y1', { group: YOUTH })).body).toEqual({ on: false });
      await post('admin/followup', 'owner', { on: true });
      expect((await get('follow-up', 'y2')).body).toEqual({ on: true });
    });
    it('knows who is new and who has gone quiet', async () => {
      await post('admin/followup', 'owner', { on: true });
      await addViewer(upstash.call, 'new@x.com', [YOUTH]);
      const { followUpList } = await import('../features/followup');
      const kinds = async (now) => Object.fromEntries((await followUpList({ now })).map((r) => [r.email, r.reasons.map((x) => x.kind).join()]));
      expect((await kinds(Date.now()))['new@x.com']).toBe('new');
      expect((await kinds(later(40)))['y2@x.com']).toBe('quiet');
      expect((await kinds(later(25)))['new@x.com']).toBeUndefined();
    });
    it('shows a leader their own group, without addresses or what staff wrote', async () => {
      await post('admin/followup', 'owner', { on: true });
      const real = Date.now;
      const then = later(40);
      vi.spyOn(Date, 'now').mockImplementation(() => then + (real() % 1000));
      try {
        await post('admin/followup', 'all', { email: 'y2@x.com', text: 'From staff' });
        const res = await get('follow-up', 'y1', { group: YOUTH });
        expect(res.body.people).toMatchObject([{ notes: [], done: false }]);
        expect(JSON.stringify(res.body)).not.toMatch(/@|From staff/);
        const { person } = res.body.people[0];
        await post('follow-up', 'y1', { group: YOUTH, person, text: 'Rang them' });
        await post('follow-up', 'y1', { group: YOUTH, person, done: true });
        const all = (await get('admin/followup', 'all')).body.people.find((p) => p.email === 'y2@x.com');
        expect([all.done, all.notes.map((n) => n.text)]).toEqual([true, ['From staff', 'Rang them']]);
        for (const who of ['y2', 'd1', 'all']) expect((await get('follow-up', who, { group: YOUTH })).status, who).toBe(404);
        expect((await post('follow-up', 'y1', { group: YOUTH, person: 'made-up', done: true })).status).toBe(404);
      } finally {
        vi.restoreAllMocks();
      }
    });
  });

  describe('searching by meaning', () => {
    // Two directions: what is about sheep, and everything else.
    const vector = (text) => Array.from({ length: 256 }, (_, i) => ((/lost|sheep|hijo/i.test(text) ? i < 128 : i >= 128) ? 90 : 3));
    const sent = [];
    beforeEach(async () => {
      sent.length = 0;
      process.env.VOYAGE_API_KEY = 'voyage';
      outside.hosts['api.voyageai.com'] = (url, init) => {
        const { input } = JSON.parse(init.body);
        sent.push(...input);
        return { data: input.map((text, index) => ({ index, embedding: vector(text) })) };
      };
      await say(V3, [[0, 'Wear a helmet'], [200, 'El hijo perdido vuelve']]);
      await say(V2, [[0, 'The lost anchor']]);
    });
    it('finds the moment, among what the caller may watch', async () => {
      expect((await post('admin/meaning', 'all', {})).body).toEqual({ done: 2, waiting: 0, failed: 0 });
      const { results } = (await post('meaning', 'y1', { query: 'lost sheep' })).body;
      expect(results).toMatchObject([{ guid: V3, at: 200, text: 'El hijo perdido vuelve' }]);
      expect((await post('meaning', 'd1', { query: 'lost sheep' })).body.results.map((r) => r.guid).sort()).toEqual([V2, V3]);
      expect(sent.join()).not.toContain('@');
    });
    it('goes over a corrected transcript again, and forgets a deleted video', async () => {
      await post('admin/meaning', 'all', {});
      const { forgetVideoFeatures } = await import('../features/cleanup');
      await forgetVideoFeatures(V3);
      expect(await upstash.call('HKEYS', `${PREFIX}meaning_index`)).toEqual([V2]);
      expect(await upstash.call('EXISTS', `${PREFIX}meaning:${V3}`)).toBe(0);
    });
    it('says so when the service does not answer, and is absent without a key', async () => {
      outside.hosts['api.voyageai.com'] = () => new Response('{}', { status: 500 });
      expect((await post('admin/meaning', 'all', {})).status).toBe(502);
      delete process.env.VOYAGE_API_KEY;
      expect((await get('meaning', 'y1')).body).toEqual({ on: false });
      expect((await post('meaning', 'y1', { query: 'lost sheep' })).status).toBe(404);
    });
  });

  describe('voices and clips', () => {
    const headers = { authorization: `Bearer ${STORAGE.CRON_SECRET}` };
    const job = (query) => call('cron/media', { as: null, headers, query });
    const made = (body) => call('cron/media', { as: null, headers, method: 'POST', body });
    beforeEach(() => Object.assign(process.env, STORAGE));

    it('the job is closed to anyone without the secret, and absent without storage', async () => {
      expect((await call('cron/media', { as: 'owner' })).status).toBe(401);
      delete process.env.BUNNY_STORAGE_KEY;
      expect((await job({})).status).toBe(404);
    });
    it('a translation is spoken, heard by staff, and published', async () => {
      const { saveTranscriptCues, saveTranscriptLanguages } = await import('../portal');
      await say(V3, [[0, 'God is good.']]);
      await saveTranscriptCues(V3, 'es', [{ start: 0, end: 2, text: 'Dios es' }, { start: 2, end: 4, text: 'bueno.' }]);
      await saveTranscriptLanguages(V3, 'en', ['en', 'es']);
      expect((await post('admin/voices', 'all', { video: V3, lang: 'en', ask: 'low' })).status).toBe(400);
      expect((await post('admin/voices', 'scoped', { video: V3, lang: 'es', ask: 'high' })).status).toBe(200);
      expect((await job({ peek: '1' })).body.waiting).toBe(0);
      const { voices } = (await job({ voices: '1' })).body;
      expect(voices).toMatchObject([{ voice: 'es-US-Chirp3-HD-Kore', parts: [{ start: 0, end: 4, text: 'Dios es bueno.' }] }]);
      // Said to be made, but not in storage.
      expect((await made({ kind: 'voice', id: voices[0].id, ok: true })).status).toBe(409);
      outside.files.set(`/zone/${voices[0].path}`, Buffer.from('mp3'));
      expect((await made({ kind: 'voice', id: voices[0].id, ok: true })).status).toBe(200);
      expect((await get('voice', 'y1', { video: V3 })).body.voices).toEqual([]);
      await post('admin/voices', 'all', { video: V3, lang: 'es', publish: true });
      expect((await get('voice', 'y1', { video: V3 })).body.voices).toMatchObject([{ lang: 'es', url: expect.stringContaining('token=') }]);
      await saveTranscriptCues(V3, 'es', [{ start: 0, end: 2, text: 'Dios es muy bueno.' }]);
      expect((await get('admin/voices', 'all', { video: V3 })).body.languages[0].old).toBe(true);
    });
    it('a clip is asked for, made, and approved before it can be called so', async () => {
      const ask = (more) => post('admin/clips', 'scoped', { video: V1, title: 'Hope', start: 10, end: 40, fit: 'left', captions: true, ...more });
      for (const bad of [{ end: 12 }, { end: 400 }, { start: -1 }, { title: '' }, { start: 700, end: 720 }]) expect((await ask(bad)).status, JSON.stringify(bad)).toBe(400);
      expect((await ask({ video: V2 })).status).toBe(404);
      await say(V1, [[8, 'Before'], [20, 'During'], [50, 'After']]);
      expect((await ask()).status).toBe(200);
      const { clips } = (await job({})).body;
      expect(clips).toMatchObject([{ start: 10, end: 40, fit: 'left', cues: [{ start: 0, end: 3, text: 'Before' }, { start: 10, end: 15, text: 'During' }] }]);
      expect((await post('admin/clips', 'all', { id: clips[0].id, approve: true })).status).toBe(409);
      outside.files.set(`/zone/${clips[0].path}`, Buffer.from('mp4'));
      await made({ kind: 'clip', id: clips[0].id, ok: true });
      expect((await post('admin/clips', 'all', { id: clips[0].id, approve: true })).status).toBe(200);
      expect((await get('admin/clips', 'all')).body.clips).toMatchObject([{ state: 'approved', url: expect.stringContaining('token=') }]);
      await (await import('../features/cleanup')).forgetVideoFeatures(V1);
      expect(outside.files.size).toBe(0);
    });
    it('moments are suggested from the transcript, within its bounds', async () => {
      process.env.ANTHROPIC_API_KEY = 'x';
      await say(V1, Array.from({ length: 20 }, (_, i) => [i * 5, `Line ${i + 1}`]));
      const idea = { title: 'T', why: 'W' };
      outside.answers.push({ clips: [{ first: 2, last: 8, ...idea }, { first: 90, last: 99, ...idea }, { first: 8, last: 2, ...idea }] });
      const { ideas } = (await post('admin/clips', 'all', { video: V1, suggest: true })).body;
      expect(ideas).toMatchObject([{ start: 5, end: 40, url: expect.stringContaining(`${V1}?t=5`) }]);
    });
  });

  describe('children', () => {
    const PIN = '2468';
    const ready = async () => {
      await post('admin/kids', 'owner', { on: true });
      const field = `${PREFIX}feature_settings`;
      await upstash.call('HSET', field, 'family', JSON.stringify({ on: true, since: 1 }));
      await post('admin/kids', 'all', { videoIds: [V1, V2], suitable: true });
      (await import('../features/kidMode')).forgetWhatIsKnown();
    };
    const family = async (as = 'y1') => {
      await post('kids-mode', as, { profiles: [{ name: 'Ana' }, { name: 'Ben' }] });
      await post('kids-mode', as, { pin: PIN });
      return (await get('kids-mode', as)).body.profiles.map((p) => p.id);
    };
    it('are an owner’s to allow, and need a number before anything is handed over', async () => {
      expect((await post('admin/kids', 'all', { on: true })).status).toBe(403);
      expect((await get('kids-mode', 'y1')).body).toEqual({ on: false });
      await post('admin/kids', 'owner', { on: true });
      await post('kids-mode', 'y1', { profiles: [{ name: 'Ana' }] });
      const [{ id }] = (await get('kids-mode', 'y1')).body.profiles;
      expect((await post('kids-mode', 'y1', { start: id })).body.error).toContain('number');
      await post('kids-mode', 'y1', { pin: PIN });
      // Another running copy may not know yet that it is in use.
      expect((await post('kids-mode', 'y1', { start: id })).body.error).toContain('minute');
      for (const pin of ['123', 'abcd', 1234]) expect((await post('kids-mode', 'y1', { pin })).status).toBe(400);
      expect(JSON.stringify(await upstash.call('GET', `${PREFIX}kids:y1@x.com`))).not.toContain(PIN);
    });
    it('see only what is marked and the parent may watch, even an owner’s or staff’s', async () => {
      await ready();
      for (const as of ['y1', 'all', 'owner']) {
        state.sid = as;
        const [ana] = await family(as);
        expect((await get('kids', as)).status, 'not in the mode').toBe(401);
        expect((await post('kids-mode', as, { start: ana })).status, as).toBe(200);
        const shown = (await get('kids', as)).body.videos;
        if (as === 'y1') expect(shown.map((v) => v.guid)).toEqual([V1]);
        expect(shown.map((v) => v.guid)).not.toContain(V3);
        expect((await get('kids', as, { video: V3 })).status).toBe(404);
        for (const name of ['nav', 'watch-extras', 'prayer', 'my-notes', 'kids-mode', 'giving', 'admin/tools', 'admin/kids', 'groups']) {
          expect([401, 403], `${as} ${name}`).toContain((await get(name, as, { video: V1 })).status);
        }
      }
      state.sid = 'another browser of theirs';
      expect((await get('nav', 'y1')).status).toBe(200);
    });
    it('do not see what is published to staff only, through a member of staff', async () => {
      await ready();
      const [ana] = await family('all');
      await post('admin/publishing', 'all', { video: V1, hide: true });
      await post('kids-mode', 'all', { start: ana });
      expect((await get('kids', 'all')).body.videos.map((v) => v.guid)).not.toContain(V1);
      expect((await get('kids', 'all', { video: V1 })).status).toBe(404);
    });
    it('each have their own place in a video', async () => {
      await ready();
      const [ana, ben] = await family();
      const leave = () => post('kids', 'y1', { pin: PIN });
      await post('kids-mode', 'y1', { start: ana });
      const play = (await get('kids', 'y1', { video: V1 })).body;
      expect(play).toMatchObject({ at: 0, embedUrl: expect.stringContaining(V1) });
      await post('kids', 'y1', { video: V1, seconds: 120, duration: 600 });
      expect((await post('kids', 'y1', { video: V3, seconds: 1, duration: 600 })).status).toBe(404);
      expect((await get('kids', 'y1')).body.videos[0]).toMatchObject({ at: 120, done: false });
      await leave();
      await post('kids-mode', 'y1', { start: ben });
      expect((await get('kids', 'y1')).body.videos[0].at).toBe(0);
      await leave();
      await post('kids-mode', 'y1', { profiles: [{ id: ben, name: 'Ben' }] });
      expect(await upstash.call('EXISTS', `${PREFIX}kid_progress:y1@x.com`)).toBe(0);
    });
    it('cannot leave by guessing', async () => {
      await ready();
      const [ana] = await family();
      await post('kids-mode', 'y1', { start: ana });
      const tries = [];
      for (let i = 0; i < 6; i += 1) tries.push((await post('kids', 'y1', { pin: `111${i}` })).status);
      expect(tries).toEqual([403, 403, 403, 403, 403, 429]);
      expect((await post('kids', 'y1', { pin: PIN })).status).toBe(429);
      await upstash.call('DEL', `${PREFIX}kid_pin:y1@x.com`);
      expect((await post('kids', 'y1', { pin: PIN })).status).toBe(200);
      expect((await get('nav', 'y1')).status).toBe(200);
    });
    it('stay locked in when the portal turns it off, or Redis stops answering', async () => {
      await ready();
      const [ana] = await family();
      await post('kids-mode', 'y1', { start: ana });
      await post('admin/kids', 'owner', { on: false }).catch(() => {});
      await upstash.call('HSET', `${PREFIX}feature_settings`, 'family', JSON.stringify({ on: false, since: 1 }));
      expect((await get('nav', 'y1')).status).toBe(401);
      const { kidOf } = await import('../features/kidMode');
      const session = (sid, email) => ({ user: { email }, internal: { sid } });
      const isOwner = (email) => email === 'owner@x.com';
      const quiet = vi.spyOn(console, 'error').mockImplementation(() => {});
      const real = globalThis.fetch;
      globalThis.fetch = async () => new Response('{"error":"down"}', { status: 500 });
      try {
        expect(await kidOf(session('a', 'y1@x.com'), isOwner)).toMatchObject({ profile: ana });
        expect(await kidOf(session('never seen', 'y2@x.com'), isOwner)).toEqual({ profile: null });
        expect(await kidOf(session('never seen', 'owner@x.com'), isOwner)).toBe(null);
      } finally {
        globalThis.fetch = real;
        quiet.mockRestore();
      }
    }, 20000);
    it('are sent back to their page from any other', async () => {
      await ready();
      const [ana] = await family();
      const { keepToKids } = await import('../features/kidGate');
      const { auth0 } = await import('../auth0');
      const go = async (path) => {
        const res = await keepToKids(auth0, { url: `https://portal.example${path}`, nextUrl: new URL(`https://portal.example${path}`) });
        return res && (res.headers.get('location') || res.status);
      };
      expect(await go('/')).toBe(null);
      await post('kids-mode', 'y1', { start: ana });
      expect([await go('/'), await go('/kidsx'), await go('/auth/profile'), await go('/api/videos')]).toEqual([
        'https://portal.example/kids', 'https://portal.example/kids', 'https://portal.example/kids', 403,
      ]);
      for (const path of ['/kids', '/api/kids', '/auth/logout', '/api/auth/logout', '/api/theme']) expect(await go(path), path).toBe(null);
      expect(await auth0.getSession()).toBe(null);
    });
    it('are forgotten with the parent', async () => {
      await ready();
      const [ana] = await family();
      await post('kids-mode', 'y1', { start: ana });
      await post('kids', 'y1', { video: V1, seconds: 120, duration: 600 });
      await (await import('../viewerData')).forgetViewerData('y1@x.com');
      expect((await upstash.call('KEYS', '*')).filter((key) => /kids:|kid_progress/.test(key))).toEqual([]);
    });
  });

  describe('giving', () => {
    const settings = { on: true, currency: 'gbp', amounts: [10, 25], funds: ['General', 'Roof'], name: 'Grace', address: '1 High St', line: 'Charity 1', timeZone: 'America/New_York' };
    let asked;
    let customers;
    beforeEach(() => {
      process.env.STRIPE_SECRET_KEY = 'sk_test_x';
      asked = [];
      customers = 0;
      const at = (iso) => Date.parse(iso) / 1000;
      outside.hosts['api.stripe.com'] = (url, init) => {
        const form = Object.fromEntries(new URLSearchParams(init.body || url.search));
        asked.push({ path: url.pathname.slice(4), auth: init.headers.authorization, form });
        switch (url.pathname.slice(4)) {
          case 'customers':
            customers += 1;
            return { id: `cus_${customers}` };
          case 'checkout/sessions':
            if (form.customer === 'cus_1' && customers === 1 && form['metadata[old]']) return {};
            return { url: 'https://checkout.stripe.com/pay' };
          case 'billing_portal/sessions':
            return { url: 'https://billing.stripe.com/x' };
          case 'subscriptions':
            return { data: [{ status: 'active', items: { data: [{ price: { unit_amount: 2500, currency: 'gbp' } }] }, metadata: { fund: 'Roof' } }, { status: 'canceled' }] };
          case 'charges':
            return {
              has_more: false,
              data: [
                { id: 'ch_4', status: 'succeeded', paid: true, amount: 700, currency: 'gbp', created: at('2026-01-01T02:00:00Z'), metadata: { fund: 'Roof' } },
                { id: 'ch_3', status: 'succeeded', paid: true, amount: 2500, currency: 'gbp', created: at('2025-06-01T12:00:00Z'), metadata: {} },
                { id: 'ch_2', status: 'succeeded', paid: true, amount: 1000, amount_refunded: 400, currency: 'gbp', created: at('2025-03-01T12:00:00Z'), metadata: { fund: 'General' } },
                { id: 'ch_1', status: 'failed', paid: false, amount: 9900, currency: 'gbp', created: at('2025-02-01T12:00:00Z'), metadata: {} },
                { id: 'ch_0', status: 'succeeded', paid: true, amount: 100, currency: 'gbp', created: at('2025-01-01T02:00:00Z'), metadata: {} },
              ],
            };
          default:
            return new Response('{}', { status: 404 });
        }
      };
    });
    it('is set up by an owner, and by nobody else', async () => {
      expect((await post('admin/giving', 'all', { settings })).status).toBe(403);
      expect((await post('admin/giving', 'owner', { settings: { ...settings, name: '' } })).status).toBe(400);
      expect((await get('giving', 'y1')).body).toEqual({ on: false });
      expect((await post('giving', 'y1', { amount: 10, fund: 'Roof' })).status).toBe(404);
      await post('admin/giving', 'owner', { settings });
      expect((await get('giving', 'y1')).body).toMatchObject({ on: true, currency: 'gbp', given: false });
      expect((await get('admin/giving', 'owner')).body.test).toBe(true);
      delete process.env.STRIPE_SECRET_KEY;
      expect((await get('giving', 'y1')).body).toEqual({ on: false });
    });
    it('sends the giver to Stripe, once or every month, as one customer', async () => {
      await post('admin/giving', 'owner', { settings });
      for (const bad of [{ amount: 0 }, { amount: -5 }, { amount: 'x' }, { amount: 10, fund: 'Mine' }]) expect((await post('giving', 'y1', { fund: 'Roof', ...bad })).status).toBe(400);
      expect(asked).toEqual([]);
      expect((await post('giving', 'y1', { amount: 12.5, fund: 'Roof' })).body.url).toBe('https://checkout.stripe.com/pay');
      await post('giving', 'y1', { amount: 25, fund: 'General', monthly: true });
      const [once, monthly] = asked.filter((a) => a.path === 'checkout/sessions').map((a) => a.form);
      expect(once).toMatchObject({ mode: 'payment', customer: 'cus_1', submit_type: 'donate', 'line_items[0][price_data][unit_amount]': '1250', 'payment_intent_data[metadata][fund]': 'Roof' });
      expect(monthly).toMatchObject({ mode: 'subscription', customer: 'cus_1', 'line_items[0][price_data][recurring][interval]': 'month' });
      expect(customers).toBe(1);
    });
    it('makes the customer again when Stripe no longer has them', async () => {
      await post('admin/giving', 'owner', { settings });
      await upstash.call('HSET', `${PREFIX}givers`, 'y1@x.com', 'cus_gone');
      const before = outside.hosts['api.stripe.com'];
      outside.hosts['api.stripe.com'] = (url, init) =>
        String(init.body).includes('cus_gone') ? new Response(JSON.stringify({ error: { code: 'resource_missing', param: 'customer' } }), { status: 400 }) : before(url, init);
      expect((await post('giving', 'y1', { amount: 10, fund: 'Roof' })).status).toBe(200);
      expect(await upstash.call('HGET', `${PREFIX}givers`, 'y1@x.com')).toBe('cus_1');
    });
    it('adds up a year by the organisation’s own calendar, less what was given back', async () => {
      await post('admin/giving', 'owner', { settings });
      expect((await get('giving', 'y1', { year: '2025' })).body).toMatchObject({ gifts: [], totals: [] });
      await post('giving', 'y1', { amount: 10, fund: 'Roof' });
      const { gifts, totals, line } = (await get('giving', 'y1', { year: '2025' })).body;
      expect(gifts).toEqual([
        { day: '2025-03-01', fund: 'General', amount: 6, currency: 'gbp' },
        { day: '2025-06-01', fund: 'Monthly gift', amount: 25, currency: 'gbp' },
        { day: '2025-12-31', fund: 'Roof', amount: 7, currency: 'gbp' },
      ]);
      expect([totals, line]).toEqual([[{ currency: 'gbp', amount: 38 }], 'Charity 1']);
      expect(asked.find((a) => a.path === 'charges').form.customer).toBe('cus_1');
    });
    it('can still be stopped, and looked up, after it is closed', async () => {
      await post('admin/giving', 'owner', { settings });
      await post('giving', 'y1', { amount: 10, fund: 'Roof' });
      await post('admin/giving', 'owner', { settings: { ...settings, on: false } });
      expect((await get('giving', 'y1')).body).toMatchObject({ on: false, given: true, monthly: [{ amount: 25, fund: 'Roof' }] });
      expect((await post('giving', 'y1', { manage: true })).body.url).toContain('billing');
      expect((await post('giving', 'y1', { amount: 10, fund: 'Roof' })).status).toBe(404);
      expect((await post('giving', 'd1', { manage: true })).status).toBe(404);
    });
    it('never repeats what Stripe said about how it is set up', async () => {
      const quiet = vi.spyOn(console, 'error').mockImplementation(() => {});
      await post('admin/giving', 'owner', { settings });
      outside.hosts['api.stripe.com'] = () => new Response(JSON.stringify({ error: { type: 'invalid_request_error', message: 'Invalid API Key sk_live_abc' } }), { status: 401 });
      const res = await post('giving', 'y1', { amount: 10, fund: 'Roof' });
      expect(res.status).toBeGreaterThanOrEqual(500);
      expect(JSON.stringify([res.body, quiet.mock.calls.map(String)])).not.toContain('sk_live');
      quiet.mockRestore();
    });
  });

  it('every new viewer page asks who is there', () => {
    for (const page of ['family', 'giving', 'prayer', 'serving', 'outline/[id]']) expect(readFileSync(`pages/${page}.js`, 'utf8'), page).toMatch(/getServerSideProps = withMonitorPage\((pageViewer|gssp)\)/);
    expect(readFileSync('pages/kids.js', 'utf8')).toMatch(/getServerSideProps = withMonitorPage\(pageKid\)/);
  });
});
