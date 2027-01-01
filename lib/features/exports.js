// The four CSV exports. Each needs the capability that already lets the same
// person read the same thing on screen, and none is offered to group-scoped
// staff: a file of everyone is not theirs to take.
import { allVideos, auditEntries, listShares, listViewers } from '../portal';
import { toCsv } from './csv';
import { inBatches } from './util';
import { percentPlayed } from './watched';
import { watchingOf } from './watchedStore';

const minutes = (seconds) => Math.round((seconds / 60) * 10) / 10;
const titleMap = async () => new Map((await allVideos()).map((v) => [v.guid, v.title]));

async function viewers() {
  const rows = (await listViewers()).map((v) => [v.email, v.groups.join('; '), v.lastSeen || '', v.addedAt || '']);
  return toCsv(['Email', 'Groups', 'Last seen', 'Added'], rows);
}

// No link ids: a share link is meant for one person.
async function shares() {
  const [list, titles] = await Promise.all([listShares(), titleMap()]);
  const rows = list.map((s) => [
    titles.get(s.videoId) || s.videoId,
    s.email,
    s.status,
    s.createdAt || '',
    s.expiresAt || '',
  ]);
  return toCsv(['Video', 'Recipient', 'Status', 'Created', 'Expires'], rows);
}

async function activity() {
  const [people, titles] = await Promise.all([listViewers(), titleMap()]);
  const read = await inBatches(people, 10, (person) => watchingOf(person.email));
  // A silent gap in a record of who watched what would read as 'they did not'.
  if (read.some((r) => r.error)) throw new Error('Could not read every viewer');
  const rows = [];
  people.forEach((person, i) => {
    const { masks, progress, finished } = read[i].value;
    for (const guid of new Set([...Object.keys(progress), ...Object.keys(masks)])) {
      const p = progress[guid] || { seconds: 0, duration: 0, updatedAt: null, title: '' };
      rows.push([
        person.email,
        titles.get(guid) || p.title || guid,
        minutes(p.seconds),
        minutes(p.duration),
        masks[guid] ? percentPlayed(masks[guid]) : '',
        finished(guid) ? 'yes' : 'no',
        p.updatedAt || '',
      ]);
    }
  });
  return toCsv(
    ['Viewer', 'Video', 'Stopped at (min)', 'Length (min)', 'Played (%)', 'Finished', 'Last watched'],
    rows
  );
}

async function auditLog() {
  const rows = (await auditEntries()).map((e) => [e.at || '', e.actor || '', e.action || '', e.detail || '']);
  return toCsv(['When', 'Who', 'Action', 'Detail'], rows);
}

export const EXPORTS = {
  viewers: { cap: 'viewersRead', label: 'Viewers', build: viewers },
  shares: { cap: 'sharesRead', label: 'Share links', build: shares },
  activity: { cap: 'analyticsRead', label: 'Watch activity', build: activity },
  audit: { cap: 'auditRead', label: 'Audit log', build: auditLog },
};
