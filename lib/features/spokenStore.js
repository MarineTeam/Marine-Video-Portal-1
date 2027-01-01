// The passages each transcript says, worked out once and kept.
//
//   spokenrefs   hash, video id -> JSON list of labels (possibly empty)
//
// A cache of something derived: the captions store drops a video's entry when
// its transcript changes, and the next search rebuilds it. An existing library
// is filled in the same way, a few videos per search rather than all at once,
// so the first searches after this shipped may not yet know every recording.
import { parseReferences } from '../scripture';
import { db, k } from '../portal';
import { spokenReferences } from './spoken';
import { defaultCues } from './transcriptRead';
import { parseRecord } from './util';

const KEY = () => k('spokenrefs');
const PER_CALL = 25;

// id -> labels, for the given ids. Never throws: passages from speech add to a
// search that works without them.
export async function spokenLabels(ids) {
  try {
    const stored =
      ids.length === 1 ? { [ids[0]]: await db().hget(KEY(), ids[0]) } : (await db().hgetall(KEY())) || {};
    const out = {};
    for (const id of ids) {
      const labels = parseRecord(stored[id]);
      if (Array.isArray(labels)) out[id] = labels.map(String);
    }
    const unknown = ids.filter((id) => !out[id]);
    if (!unknown.length) return out;
    const transcribed = new Set(((await db().hkeys(k('transcripts'))) || []).map(String));
    const todo = unknown.filter((id) => transcribed.has(id)).slice(0, PER_CALL);
    if (!todo.length) return out;
    const cues = await defaultCues(todo);
    const fresh = {};
    for (const id of todo) {
      out[id] = spokenReferences((cues[id] || []).map((cue) => cue.text).join(' '));
      fresh[id] = JSON.stringify(out[id]);
    }
    await db().hset(KEY(), fresh);
    return out;
  } catch (err) {
    console.error('Could not read spoken passages:', err);
    return {};
  }
}

// id -> parsed references, the shape lib/scripture.js matches against.
export async function spokenRefs(ids) {
  const labels = await spokenLabels(ids);
  return Object.fromEntries(Object.entries(labels).map(([id, list]) => [id, parseReferences(list.join('\n'))]));
}
