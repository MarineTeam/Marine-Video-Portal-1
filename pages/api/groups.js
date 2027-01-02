// The caller's small groups (lib/features/groupSpaces.js).
//
//   GET          -> { groups: [{ id, name, leader }] }
//   GET ?id=...  -> { group: { id, name, note, noteAt, leader, required, posts, playlists, members? } }
//   POST { id, text }   -> { post }   say something
//   POST { id, note }   -> { ok }     leaders: the note at the top
//   DELETE ?id=...&post=...           one's own, or any for a leader
//
// For the group's members and its leaders. To anyone else, staff included, a
// group does not exist here. Names only: no address is ever in an answer.
import {
  allowHourly,
  ctxForEmail,
  listGroups,
  loadLibrary,
  requireViewerCtx,
  sessionDisplayName,
  visibleFrom,
} from '../../lib/portal';
import { allowMethods, attempt, text } from '../../lib/features/http';
import { listAssignments, requiredFor } from '../../lib/features/assignments';
import { addPost, deletePost, getSpace, listSpaces, namesOf, postsIn, rememberName, setNote } from '../../lib/features/groupSpaces';
import { sharedWith } from '../../lib/features/playlists';
import { inBatches } from '../../lib/features/util';
import { watchingOf } from '../../lib/features/watchedStore';
import { withMonitorApi } from '../../lib/monitor';

export const config = { maxDuration: 60 };
const MAX_MEMBERS = 200;
const has = (list, id) => list.map(String).includes(String(id));

async function handler(req, res) {
  const ctx = await requireViewerCtx(req, res);
  if (!ctx) return;
  if (!allowMethods(req, res, ['GET', 'POST', 'DELETE'])) return;
  await attempt(res, 'Could not load the group', async () => {
    const id = text(req.method === 'POST' ? req.body?.id : req.query.id);
    if (!id) {
      if (req.method !== 'GET') return res.status(400).json({ error: 'Which group?' });
      const spaces = await listSpaces();
      if (!Object.keys(spaces).length) return res.json({ groups: [] });
      const mine = (await listGroups()).filter(
        (g) => spaces[g.id] && (has(ctx.groupIds, g.id) || spaces[g.id].leaders.includes(ctx.email))
      );
      return res.json({ groups: mine.map((g) => ({ id: g.id, name: g.name, leader: spaces[g.id].leaders.includes(ctx.email) })) });
    }

    const space = await getSpace(id);
    const group = space && (await listGroups()).find((g) => g.id === id);
    const leader = Boolean(space?.leaders.includes(ctx.email));
    if (!group || (!leader && !has(ctx.groupIds, id))) return res.status(404).json({ error: 'Not found' });

    if (req.method === 'GET') {
      await rememberName(ctx.email, await sessionDisplayName(req, res, ctx.email));
      const assignments = (await listAssignments()).filter((a) => has(a.groupIds, id));
      const [library, watching, posts, lists] = await Promise.all([
        assignments.length ? loadLibrary() : null,
        watchingOf(ctx.email),
        postsIn(id),
        sharedWith(id),
      ]);
      const sharers = await namesOf([...new Set(lists.map((list) => list.owner))]);
      const owedBy = async (who, theirs) =>
        library ? requiredFor(assignments, [id], new Map((await visibleFrom(library, who)).map((v) => [v.guid, v])), theirs) : [];
      const answer = {
        id,
        name: group.name,
        note: space.note,
        noteAt: space.noteAt,
        leader,
        required: has(ctx.groupIds, id) ? await owedBy(ctx, watching) : [],
        // Titles only: the playlists page works out which videos to show whom.
        playlists: lists.map((list) => ({ id: list.id, title: list.title, by: sharers[list.owner] || '' })),
        posts: posts.slice(-200).map((p) => ({
          id: p.id,
          name: p.name,
          text: p.text,
          at: p.at,
          canDelete: leader || p.email === ctx.email,
        })),
      };
      if (leader) {
        const emails = group.members.slice(0, MAX_MEMBERS);
        const names = await namesOf(emails);
        const rows = await inBatches(emails.filter((e) => names[e]), 8, async (email) => {
          const who = await ctxForEmail(email);
          if (!who) return null;
          const owed = await owedBy(who, await watchingOf(email));
          const videos = owed.flatMap((item) => item.videos);
          return { name: names[email], finished: videos.filter((v) => v.finished).length, total: videos.length };
        });
        answer.members = rows.map((row) => row.value).filter(Boolean).sort((a, b) => a.name.localeCompare(b.name));
        answer.unnamed = group.members.length - answer.members.length;
      }
      return res.json({ group: answer });
    }

    if (req.method === 'DELETE') {
      const post = (await postsIn(id)).find((p) => p.id === text(req.query.post));
      if (!post || (!leader && post.email !== ctx.email)) return res.status(404).json({ error: 'Not found' });
      await deletePost(id, post.id);
      return res.json({ ok: true });
    }

    if (typeof req.body.note === 'string') {
      if (!leader) return res.status(403).json({ error: 'Only a leader can change the note' });
      await setNote(id, req.body.note);
      return res.json({ ok: true });
    }
    if (!(await allowHourly('grouppost', ctx.email, 30))) {
      return res.status(429).json({ error: 'That is a lot of posts. Wait a little and go again.' });
    }
    const name = await sessionDisplayName(req, res, ctx.email);
    const post = await addPost(id, { email: ctx.email, name, text: req.body.text });
    if (!post) return res.status(400).json({ error: 'Write something first' });
    return res.json({ post: { id: post.id, name, text: post.text, at: post.at, canDelete: true } });
  });
}

export default withMonitorApi(handler);
