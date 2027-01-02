// The caller's own playlists, and the ones shared with their groups.
//
//   GET                -> { mine, shared, groups }   lists with their videos
//   GET ?video=...     -> { lists: [{ id, title, has }] }   for the watch page
//   POST { title, video? }                 -> { id }        a new one
//   POST { id, title?, videoIds?, group? } -> { ok }        group '' unshares
//   POST { id, video, on }                 -> { ok }        put in, or take out
//   POST { id: 'favorites', video, on }    -> { ok }        made on first use
//   DELETE ?id=...     -> { ok }
//
// Everyone is shown only the videos they may watch themselves, in a shared list
// too; `hidden` says how many were left out of one's own.
import { allowHourly, listGroups, requireViewerCtx, sessionDisplayName, visibleVideo, visibleVideos } from '../../lib/portal';
import { allowMethods, attempt, text } from '../../lib/features/http';
import { listSpaces, namesOf, rememberName, spaceFor } from '../../lib/features/groupSpaces';
import { changePlaylist, createPlaylist, deletePlaylist, FAVORITES, playlistOf, playlistsOf, setFavorite, sharedWith } from '../../lib/features/playlists';
import { allTags } from '../../lib/features/tags';
import { watchingOf } from '../../lib/features/watchedStore';
import { withMonitorApi } from '../../lib/monitor';

async function myGroups(ctx) {
  const spaces = await listSpaces();
  if (!Object.keys(spaces).length) return [];
  return (await listGroups())
    .filter((g) => spaces[g.id] && (ctx.groupIds.map(String).includes(g.id) || spaces[g.id].leaders.includes(ctx.email)))
    .map(({ id, name }) => ({ id, name }));
}

async function everything(ctx) {
  const [mine, groups, { videos }, tags, watching] = await Promise.all([
    playlistsOf(ctx.email),
    myGroups(ctx),
    visibleVideos(ctx),
    allTags(),
    watchingOf(ctx.email),
  ]);
  const byGuid = new Map(videos.map((v) => [v.guid, v]));
  const show = (list) => {
    const shown = list.videoIds.filter((guid) => byGuid.has(guid));
    return {
      id: list.id,
      title: list.title,
      group: groups.find((g) => g.id === list.groupId) || null,
      hidden: list.videoIds.length - shown.length,
      videos: shown.map((guid) => {
        const { title, length, thumbnail } = byGuid.get(guid);
        return { guid, title, length, thumbnail, speakers: tags[guid]?.speakers || [], finished: watching.finished(guid) };
      }),
    };
  };
  const theirs = (await Promise.all(groups.map((g) => sharedWith(g.id)))).flat().filter((list) => list.owner !== ctx.email);
  const names = await namesOf([...new Set(theirs.map((list) => list.owner))]);
  return {
    mine: mine.map(show),
    shared: theirs.map((list) => ({ ...show(list), hidden: 0, by: names[list.owner] || '' })).filter((list) => list.videos.length),
    groups,
  };
}

async function handler(req, res) {
  const ctx = await requireViewerCtx(req, res);
  if (!ctx) return;
  if (!allowMethods(req, res, ['GET', 'POST', 'DELETE'])) return;
  await attempt(res, 'Could not load your playlists', async () => {
    if (req.method === 'GET') {
      const guid = text(req.query.video);
      if (!guid) return res.json(await everything(ctx));
      const lists = await playlistsOf(ctx.email);
      return res.json({ lists: lists.map((l) => ({ id: l.id, title: l.title, has: l.videoIds.includes(guid) })) });
    }
    if (req.method === 'DELETE') {
      const gone = await deletePlaylist(ctx.email, text(req.query.id));
      return gone ? res.json({ ok: true }) : res.status(404).json({ error: 'Not found' });
    }
    if (!(await allowHourly('playlist', ctx.email, 200))) {
      return res.status(429).json({ error: 'That is a lot at once. Wait a little and go again.' });
    }
    const body = req.body || {};
    const id = text(body.id);
    const guid = text(body.video);
    // Nothing is put in a list that its owner cannot watch.
    if (guid && body.on !== false && !(await visibleVideo(ctx, guid))) return res.status(404).json({ error: 'Not found' });
    if (!id) {
      const made = await createPlaylist(ctx.email, body.title, guid || null);
      return made.ok ? res.json({ id: made.playlist.id }) : res.status(400).json({ error: made.error });
    }
    if (id === FAVORITES && guid) {
      await setFavorite(ctx.email, guid, body.on !== false);
      return res.json({ ok: true });
    }
    const list = await playlistOf(ctx.email, id);
    if (!list) return res.status(404).json({ error: 'Not found' });
    const patch = {};
    if (typeof body.title === 'string') patch.title = body.title;
    if (guid) patch.videoIds = [...list.videoIds.filter((v) => v !== guid), ...(body.on === false ? [] : [guid])];
    // Reordering and taking out: never a way to add what was not there. What
    // they cannot see just now was not in front of them, so it stays.
    else if (Array.isArray(body.videoIds)) {
      const seen = new Set((await visibleVideos(ctx)).videos.map((v) => v.guid));
      patch.videoIds = [...body.videoIds.filter((v) => list.videoIds.includes(v)), ...list.videoIds.filter((v) => !seen.has(v))];
    }
    if (typeof body.group === 'string') {
      if (body.group && !(await spaceFor(ctx, body.group))) return res.status(404).json({ error: 'Not found' });
      patch.groupId = body.group || null;
      if (body.group) await rememberName(ctx.email, await sessionDisplayName(req, res, ctx.email));
    }
    await changePlaylist(ctx.email, id, patch);
    return res.json({ ok: true });
  });
}

export default withMonitorApi(handler);
