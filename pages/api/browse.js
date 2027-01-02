// The library by speaker and topic.
//
//   GET               -> { videos, speakers, topics }
//   GET ?speaker=...  -> { speaker: { name, bio }, videos }
//
// Built from the videos the caller may watch, so a speaker heard only in
// hidden ones does not appear, and their page is a 404.
import { requireViewerCtx, visibleVideos } from '../../lib/portal';
import { allowMethods, attempt, text } from '../../lib/features/http';
import { allSpeakers, allTags, countNames, tagKey } from '../../lib/features/tags';
import { watchingOf } from '../../lib/features/watchedStore';
import { withMonitorApi } from '../../lib/monitor';

async function handler(req, res) {
  const ctx = await requireViewerCtx(req, res);
  if (!ctx) return;
  if (!allowMethods(req, res, ['GET'])) return;
  await attempt(res, 'Could not load the library', async () => {
    const speaker = tagKey(text(req.query.speaker));
    const [{ videos }, tags, watching] = await Promise.all([visibleVideos(ctx), allTags(), watchingOf(ctx.email)]);
    const shown = videos.map((v) => ({
      guid: v.guid,
      title: v.title,
      length: v.length,
      thumbnail: v.thumbnail,
      publishedAt: v.publishedAt,
      speakers: tags[v.guid]?.speakers || [],
      topics: tags[v.guid]?.topics || [],
      seconds: watching.finished(v.guid) ? 0 : watching.progress[v.guid]?.seconds || 0,
      finished: watching.finished(v.guid),
    }));
    if (!speaker) return res.json({ videos: shown, speakers: countNames(shown, 'speakers'), topics: countNames(shown, 'topics') });
    const theirs = shown.filter((v) => v.speakers.some((name) => tagKey(name) === speaker));
    if (!theirs.length) return res.status(404).json({ error: 'Not found' });
    const name = theirs[0].speakers.find((n) => tagKey(n) === speaker);
    return res.json({ speaker: { name, bio: (await allSpeakers())[speaker]?.bio || '' }, videos: theirs });
  });
}

export default withMonitorApi(handler);
