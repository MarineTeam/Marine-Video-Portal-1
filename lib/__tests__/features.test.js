// The pure half of lib/features. The same file in each portal; what needs Redis
// or a route is in features.redis.test.js.
import { describe, expect, it } from 'vitest';
import { cell, toCsv } from '../features/csv';
import { clipLink, clipProblem, parseEnd } from '../features/clip';
import { digestContent, digestEmail } from '../features/digest';
import { checkInOpen, cleanEvent, embedAddress, eventView, phaseOf } from '../features/live';
import { toVtt } from '../features/captionWork';
import { fileAddress } from '../features/imports';
import { pickFor } from '../features/picks';
import { parseDays, spreadBooks } from '../features/planRules';
import { cleanChapters, timedText } from '../features/prepare';
import { qrGrid, qrPath } from '../features/qr';
import { sourceOf } from '../features/recordings';
import { standing } from '../features/signups';
import { findMoment } from '../features/moments';
import { isBackedUp } from '../features/backup';
import { applyEdits, mergeFixes, replaceEverywhere, withFixes } from '../features/transcriptFixes';
import { spokenReferences } from '../features/spoken';
import { cleanGuids, cleanLine, inBatches, parseClock } from '../features/util';
import { isFinished, maskOf, percentPlayed, sliceAt, slicesBetween } from '../features/watched';
import { threadComments } from '../comments';

const range = (n) => Array.from({ length: n }, (_, i) => i);

describe('what was played', () => {
  it('counts ordinary playback and not jumps', () => {
    expect(slicesBetween(28, 32, 600)).toEqual([0, 1]);
    expect(slicesBetween(28, 400, 600)).toEqual([]);
    expect(slicesBetween(400, 28, 600)).toEqual([]);
    expect(slicesBetween(null, 5, 600)).toEqual([]);
    expect(sliceAt(600, 600)).toBe(19);
    expect(sliceAt(5, 0)).toBeNull();
  });

  it('is finished at 18 of 20 parts, or by an old position at the end', () => {
    expect(isFinished(maskOf(range(18)), null)).toBe(true);
    expect(isFinished(maskOf(range(17)), null)).toBe(false);
    expect(isFinished(undefined, { seconds: 580, duration: 600 })).toBe(true);
    // Jumping to the end leaves the same position, but the parts say otherwise.
    expect(isFinished(maskOf([0, 19]), { seconds: 580, duration: 600 })).toBe(false);
    expect(percentPlayed(maskOf(range(20)))).toBe(100);
  });
});

describe('where a phrase is said', () => {
  const plain = (text) => text.toLowerCase().replace(/[^a-z ]/g, '').trim();
  const cues = [
    { start: 1.5, text: 'Good morning.' },
    { start: 5, text: 'Let us talk' },
    { start: 9, text: 'about rope work.' },
  ];
  it('finds it within a line and across two', () => {
    expect(findMoment(cues, 'MORNING', plain)).toMatchObject({ at: 1 });
    expect(findMoment(cues, 'talk about rope', plain)).toMatchObject({ at: 5, text: 'Let us talk about rope work.' });
  });
  it('has no answer for a short or absent phrase', () => {
    expect(findMoment(cues, 'us', plain)).toBeNull();
    expect(findMoment(cues, 'anchor', plain)).toBeNull();
    expect(findMoment(undefined, 'anchor', plain)).toBeNull();
  });
});

describe('passages said aloud', () => {
  it.each([
    ['Everyone turn to Philippians chapter two and verse five', ['Philippians 2:5']],
    ['Philippians chapter two verses five to eight', ['Philippians 2:5–8']],
    ['in first corinthians chapter thirteen', ['1 Corinthians 13']],
    ['he wrote one John chapter four', ['1 John 4']],
    ['Psalm one hundred and nineteen verse 105', ['Psalms 119:105']],
    ['Isaiah chapter fifty-three', ['Isaiah 53']],
    ['song of solomon chapter 2', ['Song of Songs 2']],
    ['John 3:16 and again John 3:16', ['John 3:16']],
  ])('%s', (text, expected) => expect(spokenReferences(text)).toEqual(expected));

  it.each(['Mark five things', 'job 3 is done', 'the next act chapter 3', 'is chapter 5', 'John chapter 30', ''])(
    'nothing in: %s',
    (text) => expect(spokenReferences(text)).toEqual([])
  );
});

describe('correcting a transcript', () => {
  const cues = [
    { start: 0, text: 'Ben sat on the bench' },
    { start: 4, text: 'ben left' },
  ];
  it('replaces whole words in any case, and takes $ literally', () => {
    expect(replaceEverywhere(cues, 'ben', 'Len $& $1')).toEqual([
      { index: 0, from: cues[0].text, to: 'Len $& $1 sat on the bench' },
      { index: 1, from: cues[1].text, to: 'Len $& $1 left' },
    ]);
    expect(replaceEverywhere(cues, '.*', 'x')).toEqual([]);
  });
  it('refuses an edit to a line that changed, and an empty one', () => {
    expect(applyEdits(cues, [{ index: 0, from: 'else', to: 'x' }]).error).toBeTruthy();
    expect(applyEdits(cues, [{ index: 9, from: 'else', to: 'x' }]).error).toBeTruthy();
    expect(applyEdits(cues, [{ index: 0, from: cues[0].text, to: ' ' }]).error).toBeTruthy();
  });
  it('remembers the original words through a second correction', () => {
    const once = mergeFixes([], [{ start: 4, from: 'ben left', to: 'Len left' }]);
    const twice = mergeFixes(once, [{ start: 4, from: 'Len left', to: 'Len went' }]);
    expect(withFixes(cues, twice)[1].text).toBe('Len went');
    expect(mergeFixes(twice, [{ start: 4, from: 'Len went', to: 'ben left' }])).toEqual([]);
  });
});

describe('clips', () => {
  it('reads an end only when it is after the start', () => {
    expect([parseEnd('90', 30), parseEnd('1:30', 30), parseEnd('20', 30), parseEnd(['90'], 30), parseEnd('x')]).toEqual([
      90, 90, null, null, null,
    ]);
    expect(parseClock('1:02:34')).toBe(3754);
  });
  it('keeps the rest of the address', () => {
    expect(clipLink('https://p.example/watch/v?lang=fr&t=3#c', 70.4, 95)).toBe(
      'https://p.example/watch/v?lang=fr&t=70&end=95'
    );
    expect(clipProblem(10, 5)).toBeTruthy();
    expect(clipProblem(10, 20, 600)).toBe('');
  });
});

describe('live events', () => {
  it.each([
    ['https://www.youtube.com/watch?v=abcdefghijk&t=3', 'https://www.youtube-nocookie.com/embed/abcdefghijk'],
    ['https://youtube.com/live/abcdefghijk?feature=share', 'https://www.youtube-nocookie.com/embed/abcdefghijk'],
    ['https://vimeo.com/event/123/abc', 'https://vimeo.com/event/123/embed/abc'],
    ['https://vimeo.com/123/abc', 'https://player.vimeo.com/video/123?h=abc'],
    ['https://example.com/x', null],
    ['https://youtube.com/@channel', null],
    ['not an address', null],
  ])('%s', (given, expected) => expect(embedAddress(given)).toBe(expected));

  it('opens 15 minutes early and ends by itself', () => {
    const at = Date.parse('2030-01-01T10:00:00Z');
    const event = { startsAt: '2030-01-01T10:00:00Z', endsAt: null, embedUrl: 'x' };
    const phases = [-16, -14, 1, 359, 361].map((minutes) => phaseOf(event, at + minutes * 60000));
    expect(phases).toEqual(['upcoming', 'soon', 'on', 'on', 'over']);
    expect(eventView(event, at - 16 * 60000).embedUrl).toBeNull();
  });
});

describe('spreadsheet files', () => {
  it('quote what needs it and disarm formulas', () => {
    expect([cell('a,b'), cell('say "hi"'), cell('=1+1'), cell('@x'), cell(-5), cell(null)]).toEqual([
      '"a,b"', '"say ""hi"""', "'=1+1", "'@x", '-5', '',
    ]);
    expect(toCsv(['A'], [['é']])).toBe('\ufeffA\r\né\r\n');
  });
});

describe('the weekly email', () => {
  const now = Date.parse('2030-01-10T00:00:00Z');
  const watching = { finished: (id) => id === 'seen', progress: { half: { seconds: 90, duration: 600 } } };
  const videos = [
    { guid: 'new', title: '<b>New & bold</b>', length: 60, publishedAt: '2030-01-09T00:00:00Z' },
    { guid: 'seen', title: 'Seen', length: 60, publishedAt: '2030-01-09T00:00:00Z' },
    { guid: 'later', title: 'Later', length: 60, publishedAt: '2030-01-12T00:00:00Z' },
    { guid: 'half', title: 'Half', length: 600, publishedAt: '2029-01-09T00:00:00Z' },
  ];
  it('says what is new and unfinished, and nothing when there is nothing', () => {
    const content = digestContent({ videos, watching, required: [], now });
    expect(content.fresh.map((v) => v.guid)).toEqual(['new']);
    expect(content.unfinished.map((v) => v.guid)).toEqual(['half']);
    expect(digestContent({ videos: [], watching, required: [{ left: 0, videos: [] }], now })).toBeNull();
  });
  it('escapes titles', () => {
    const { html, text } = digestEmail({
      content: digestContent({ videos, watching, required: [], now }),
      site: 'Us', baseUrl: 'https://p.example', watchHref: (id) => `/watch/${id}`, unsubscribeUrl: 'https://p.example/u?a&b',
    });
    expect(html).toContain('&lt;b&gt;New &amp; bold&lt;/b&gt;');
    expect(text).toContain('<b>New & bold</b>');
    expect(text).toContain('https://p.example/u?a&b');
  });
});

describe('reading plans', () => {
  it('read a passage from each line, and say which cannot be', () => {
    expect(parseDays('John 3\n\nDay 2: Genesis 1-3; Psalm 1').days).toHaveLength(2);
    expect(parseDays('John 3\nhello\nMark 1').bad).toEqual([2]);
    expect(parseDays(Array(401).fill('John 3').join('\n')).tooMany).toBe(true);
  });
  it('spread books over days, leaving out no chapter', () => {
    expect(spreadBooks('Mark', 8).split('\n')).toEqual(['Mark 1-2', 'Mark 3-4', 'Mark 5-6', 'Mark 7-8', 'Mark 9-10', 'Mark 11-12', 'Mark 13-14', 'Mark 15-16']);
    expect(spreadBooks('Mark, Nowhere', 8)).toBe(null);
    for (const [books, n] of [['Mark, John', 20], ['Jude, Ruth', 3], ['Philemon', 1]]) {
      const { days, bad } = parseDays(spreadBooks(books, n));
      expect([days.length, bad]).toEqual([n, []]);
    }
  });
});

describe('suggestions', () => {
  const video = (guid) => ({ guid, publishedAt: '2020-01-01' });
  const pick = (more) =>
    pickFor({
      videos: ['a', 'b', 'c', 'd'].map(video),
      tags: { a: { speakers: ['Sam'], topics: [] }, b: { speakers: ['sam'], topics: [] } },
      watching: { progress: {}, masks: {}, finished: (g) => g === 'a' },
      series: [],
      ...more,
    });
  it('put the next part first, then what is like what was watched', () => {
    const picks = pick({ series: [{ title: 'S', videoIds: ['a', 'x', 'c'] }], popular: { d: 3 } });
    expect(picks.map((p) => [p.guid, p.why.kind])).toEqual([['c', 'series'], ['d', 'group'], ['b', 'speakers']]);
  });
  it('are none for someone with nothing to go by, and never what was watched', () => {
    expect(pick({ watching: { progress: {}, masks: {}, finished: () => false } })).toEqual([]);
    expect(pick().map((p) => p.guid)).toEqual(['b']);
  });
});

describe('events', () => {
  const base = { title: 'E', startsAt: '2030-01-01T10:00:00Z' };
  it('need somewhere to be: a stream, a place, or both', () => {
    expect(cleanEvent(base).ok).toBe(false);
    expect(cleanEvent({ ...base, location: 'Hall', embedUrl: 'https://evil.example' }).ok).toBe(false);
    expect(cleanEvent({ ...base, location: 'Hall' }).event).toMatchObject({ location: 'Hall', embedUrl: null, places: null });
    for (const places of [0, -1, 1.5, 'x']) expect(cleanEvent({ ...base, location: 'Hall', signup: true, places }).ok, String(places)).toBe(false);
  });
  it('can be recorded whoever they are for', () => {
    const embedUrl = 'https://vimeo.com/123456789';
    expect(cleanEvent({ ...base, embedUrl, record: true }).event.record).toBe(true);
    expect(cleanEvent({ ...base, embedUrl, record: true, groupIds: ['g'] }).event.record).toBe(true);
  });
  it('take check-ins from two hours before to two after', () => {
    const at = Date.parse(base.startsAt);
    const event = { ...base, endsAt: '2030-01-01T11:00:00Z' };
    expect([-121, -119, 179, 181].map((m) => checkInOpen(event, at + m * 60000))).toEqual([false, true, true, false]);
  });
  it('give places in order', () => {
    expect(standing({ places: 2 }, ['a', 'b', 'c'], 'c')).toEqual({ state: 'waiting', taken: 2, waiting: 1 });
    expect(standing({ places: null }, ['a', 'b', 'c'], 'c')).toEqual({ state: 'going', taken: 3, waiting: 0 });
  });
  it('know which services keep a recording to fetch', () => {
    const id = 'f'.repeat(32);
    expect(sourceOf(`https://customer-x.cloudflarestream.com/${id}/iframe`)).toEqual({ kind: 'cloudflare', id });
    expect(sourceOf('https://player.vimeo.com/video/123456?h=ab')).toEqual({ kind: 'vimeo', id: '123456' });
    expect(sourceOf('https://www.youtube-nocookie.com/embed/abcdefghijk')).toBe(null);
    expect(sourceOf(null)).toBe(null);
  });
  it('draw a code a camera can find', () => {
    const grid = qrGrid('https://portal.example/checkin/eabc1234?code=AbC_-123');
    expect(grid).toHaveLength(grid[0].length);
    expect((grid.length - 17) % 4).toBe(0);
    expect(qrPath(grid)).toMatch(/^M/);
    expect(qrGrid('x'.repeat(5000))).toBe(null);
  });
});

describe('getting a video ready', () => {
  it('captions are written as WebVTT, with nothing in them read as markup', () => {
    expect(toVtt([{ start: 3661.5, end: 3661.5, text: 'a <b> & --> c' }])).toBe('WEBVTT\n\n1\n01:01:01.500 --> 01:01:02.000\na &lt;b&gt; &amp; --&gt; c\n');
  });
  it('chapters are in order, once each, and inside the video', () => {
    const list = [{ seconds: 90, label: ' B ' }, { at: 0, label: 'A' }, { at: 90, label: 'again' }, { at: 700, label: 'late' }, { at: 5, label: '' }, null];
    expect(cleanChapters(list, 600)).toEqual([{ at: 0, label: 'A' }, { at: 90, label: 'B' }]);
  });
  it('transcripts are timed every half minute', () => {
    const text = timedText(Array.from({ length: 20 }, (_, i) => ({ start: i * 10, text: 'w' })));
    expect(text.match(/\[\d+\]/g)).toEqual(['[0]', '[30]', '[60]', '[90]', '[120]', '[150]', '[180]']);
  });
  it('files are fetched only from ordinary addresses', () => {
    expect(fileAddress(' https://files.example.com/a.mp4?x=1 ')).toBe('https://files.example.com/a.mp4?x=1');
    for (const raw of ['http://a.co/x', 'https://a.co:8443/x', 'https://u@a.co/x', 'https://intranet/x', 'ftp://a.co', null]) expect(fileAddress(raw), String(raw)).toBe(null);
  });
});

describe('the rest', () => {
  it('threads replies and never loses one whose parent is gone', () => {
    const threads = threadComments([
      { id: 'b', at: 2, parentId: 'a' }, { id: 'a', at: 1 }, { id: 'c', at: 3, parentId: 'missing' },
    ]);
    expect(threads.map((t) => [t.id, t.replies.map((r) => r.id)])).toEqual([['a', ['b']], ['c', []]]);
  });
  it('leaves credentials and passing things out of a backup', () => {
    for (const name of ['rl:x', 'push_subscriptions', 'push:subs', 'feed_token_email', 'feed:tokens', 'transcripts', 'transcript_langs', 'digest_sent:2030-01-07', 'peer_nonce:x', 'together:g', 'together_here:g', 'caption_draft:x:es', 'plan_sent:2030-01-07', 'imports_busy', 'media_job', 'kid_mode:x', 'kid_pin:x']) {
      expect(isBackedUp(name), name).toBe(false);
    }
    for (const name of ['viewers', 'transcript_fixes', 'comments:x', 'notes', 'settings', 'plans', 'plan_progress:a@b.c', 'playlists:a@b.c', 'signups:x', 'progress:a@b.c']) {
      expect(isBackedUp(name), name).toBe(true);
    }
  });
  it('cleans what people type and runs a batch past a failure', async () => {
    expect(cleanLine('  a\n b\u0000 ', 10)).toBe('a b');
    expect(cleanGuids(['x', null, '00000000-0000-4000-8000-000000000001', '00000000-0000-4000-8000-000000000001'], 5)).toHaveLength(1);
    const done = await inBatches([1, 2, 3], 2, async (n) => {
      if (n === 2) throw new Error('no');
      return n;
    });
    expect(done.map((r) => r.value ?? 'failed')).toEqual([1, 'failed', 3]);
  });
});
