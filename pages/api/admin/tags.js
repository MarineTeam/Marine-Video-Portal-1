// Speakers and topics.
//
//   GET -> { tags: { videoId: { speakers, topics } }, speakers: [{ name, count, bio }], topics }
//   POST { videoIds, add: { speakers, topics }, remove: {...} } -> { changed }
//   POST { rename: { kind, from, to } }                         -> { changed }
//   POST { speaker: { name, bio } }                             -> { ok }
//
// Needs the capability to manage videos, library-wide.
import { allVideos, audit, requireStaffCtx } from '../../../lib/portal';
import { allowMethods, attempt, text } from '../../../lib/features/http';
import { allSpeakers, allTags, changeTags, cleanNames, countNames, renameTag, saveSpeaker, tagKey } from '../../../lib/features/tags';
import { cleanGuids, cleanLine } from '../../../lib/features/util';
import { withMonitorApi } from '../../../lib/monitor';

async function handler(req, res) {
  const staff = await requireStaffCtx(req, res, 'videosManage', { unscoped: true });
  if (!staff) return;
  if (!allowMethods(req, res, ['GET', 'POST'])) return;
  await attempt(res, 'Could not update the tags', async () => {
    if (req.method === 'GET') {
      const [tags, bios] = await Promise.all([allTags(), allSpeakers()]);
      const list = Object.values(tags);
      return res.json({
        tags,
        speakers: countNames(list, 'speakers').map((s) => ({ ...s, bio: bios[tagKey(s.name)]?.bio || '' })),
        topics: countNames(list, 'topics'),
      });
    }
    const { videoIds, add, remove, rename, speaker } = req.body || {};
    if (rename) {
      const [to] = cleanNames([rename.to]);
      const from = text(rename.from);
      if (!to || !from || !['speakers', 'topics'].includes(rename.kind)) {
        return res.status(400).json({ error: 'Type the new name' });
      }
      const changed = await renameTag(rename.kind, from, to);
      await audit(staff.email, 'tags.rename', `${from} -> ${to} (${changed} videos)`);
      return res.json({ changed });
    }
    if (speaker) {
      const name = cleanLine(speaker.name, 80);
      if (!name) return res.status(400).json({ error: 'Which speaker?' });
      await saveSpeaker(name, speaker.bio);
      await audit(staff.email, 'tags.speaker', name);
      return res.json({ ok: true });
    }
    const known = new Set((await allVideos()).map((v) => v.guid));
    const guids = cleanGuids(videoIds, 500).filter((guid) => known.has(guid));
    const names = [add, remove].flatMap((side) => [...cleanNames(side?.speakers), ...cleanNames(side?.topics)]);
    if (!guids.length) return res.status(400).json({ error: 'Choose at least one video' });
    if (!names.length) return res.status(400).json({ error: 'Type a speaker or a topic' });
    await changeTags(guids, { add, remove });
    await audit(staff.email, 'tags.change', `${names.join(', ')} (${guids.length} videos)`);
    return res.json({ changed: guids.length });
  });
}

export default withMonitorApi(handler);
