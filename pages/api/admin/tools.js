// What the caller can use on the Tools tab, and the lists its forms pick from.
//
//   GET          -> { sections, exports }
//   GET ?pick=1  -> { videos, groups } for the forms
//
// Sections are for showing and hiding. Every route behind them checks again.
import { allVideos, listGroups, requireStaffCtx } from '../../../lib/portal';
import { allowMethods, attempt } from '../../../lib/features/http';
import { EXPORTS } from '../../../lib/features/exports';
import { peersOn } from '../../../lib/features/peers';
import { withMonitorApi } from '../../../lib/monitor';

const SECTIONS = {
  publishing: (s) => s.can('videosManage') && !s.scoped,
  series: (s) => s.can('videosManage') && !s.scoped,
  required: (s) => s.can('groupsManage') && s.can('viewersRead') && !s.scoped,
  live: (s) => s.can('videosManage') && !s.scoped,
  rota: (s) => s.can('videosManage') && s.can('viewersRead') && !s.scoped,
  voices: (s) => s.can('videosManage'),
  clips: (s) => s.can('videosManage'),
  meaning: (s) => s.can('videosManage') && !s.scoped,
  outlines: (s) => s.can('videosManage'),
  followup: (s) => s.can('viewersRead') && !s.scoped,
  kids: (s) => s.can('videosManage') && !s.scoped,
  giving: (s) => s.owner,
  prayer: (s) => s.can('commentsManage') && !s.scoped,
  plans: (s) => s.can('videosManage') && !s.scoped,
  prepare: (s) => s.can('videosManage') && !s.scoped,
  recordings: (s) => s.can('videosManage') && !s.scoped,
  captions: (s) => s.can('videosManage'),
  tags: (s) => s.can('videosManage') && !s.scoped,
  handouts: (s) => s.can('videosManage'),
  courses: (s) => s.can('videosManage') && !s.scoped,
  groupspaces: (s) => s.can('groupsManage') && s.can('viewersRead') && !s.scoped,
  summaries: (s) => s.can('videosManage'),
  listening: (s) => s.can('videosManage') && !s.scoped,
  comments: (s) => s.can('commentsManage'),
  transcripts: (s) => s.can('videosManage'),
  dropoff: (s) => s.can('analyticsRead'),
  exports: (s) => exportsFor(s).length > 0,
  backup: (s) => s.owner,
  portals: (s) => s.owner && peersOn(),
};

const exportsFor = (staff) =>
  staff.scoped
    ? []
    : Object.entries(EXPORTS)
        .filter(([, spec]) => staff.can(spec.cap))
        .map(([type, spec]) => ({ type, label: spec.label }));

// Sections whose forms pick no video.
const NO_LISTS = ['comments', 'exports', 'backup', 'groupspaces', 'plans', 'prepare', 'recordings', 'portals', 'publishing', 'rota', 'followup', 'prayer', 'meaning', 'giving'];

async function handler(req, res) {
  const staff = await requireStaffCtx(req, res, 'any');
  if (!staff) return;
  if (!allowMethods(req, res, ['GET'])) return;
  const sections = Object.keys(SECTIONS).filter((name) => SECTIONS[name](staff));
  if (req.query.pick !== '1') return res.json({ sections, exports: exportsFor(staff) });
  await attempt(res, 'Could not load the lists', async () => {
    const needsVideos = sections.some((s) => !NO_LISTS.includes(s));
    const needsGroups = sections.includes('required') || sections.includes('live');
    const [videos, groups] = await Promise.all([
      needsVideos ? allVideos() : [],
      needsGroups ? listGroups() : [],
    ]);
    return res.json({
      videos: videos.filter((v) => staff.videoAllowed(v)).map((v) => ({ guid: v.guid, title: v.title })),
      // How many, not who: the names belong to the Groups tab and its own gate.
      groups: groups.map((g) => ({ id: g.id, name: g.name, size: g.members.length })),
    });
  });
}

export default withMonitorApi(handler);
