// Comments viewers have reported, and the staff view of all comments.
//
//   commentreports   hash, '<video id>:<comment id>' -> JSON { by: [...], at }
//
// `by` holds a keyed hash of each reporter, never the address: it exists only
// so one person's second report does not count twice. The hash name must not
// begin with 'comments:' — that prefix is scanned as per-video comment lists.
import { createHmac } from 'node:crypto';
import { db, k, signingSecret } from '../portal';
import { parseComment } from '../comments';
import { parseRecord } from './util';

const KEY = () => k('commentreports');
const fieldOf = (guid, id) => `${guid}:${id}`;
const reporter = (email) => createHmac('sha256', signingSecret() || 'unset').update(email).digest('base64url').slice(0, 16);

// -> true when this is the first time this person reported it.
export async function reportComment(guid, id, email, now = Date.now()) {
  const existing = parseRecord(await db().hget(KEY(), fieldOf(guid, id)));
  const by = Array.isArray(existing?.by) ? existing.by : [];
  const who = reporter(email);
  if (by.includes(who)) return false;
  await db().hset(KEY(), { [fieldOf(guid, id)]: JSON.stringify({ by: [...by, who].slice(-50), at: now }) });
  return true;
}

export const clearReport = async (guid, id) => db().hdel(KEY(), fieldOf(guid, id));

export async function forgetReportsOn(guid) {
  const fields = ((await db().hkeys(KEY())) || []).map(String).filter((field) => field.startsWith(`${guid}:`));
  if (fields.length) await db().hdel(KEY(), ...fields);
}

// Every comment on every video: the newest `limit`, and every reported one.
// Comments are stored per video, so this walks them by SCAN — an admin opening
// a tab, not something a viewer's page does.
export async function commentsForStaff(limit = 100) {
  const reports = (await db().hgetall(KEY())) || {};
  const prefix = k('comments:');
  const all = [];
  let cursor = '0';
  do {
    const [next, keys] = await db().scan(cursor, { match: `${prefix}*`, count: 500 });
    cursor = String(next);
    for (let i = 0; i < keys.length; i += 20) {
      const page = keys.slice(i, i + 20);
      const lists = await Promise.all(page.map((key) => db().hgetall(key)));
      lists.forEach((raw, j) => {
        const guid = page[j].slice(prefix.length);
        for (const value of Object.values(raw || {})) {
          const comment = parseComment(value);
          if (!comment) continue;
          const report = parseRecord(reports[fieldOf(guid, comment.id)]);
          all.push({ guid, ...comment, reports: Array.isArray(report?.by) ? report.by.length : 0 });
        }
      });
    }
  } while (cursor !== '0');
  all.sort((a, b) => b.at - a.at);
  return { reported: all.filter((c) => c.reports > 0), recent: all.slice(0, limit), total: all.length };
}
