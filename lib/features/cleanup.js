// What the features here keep about a video or a person, deleted with it.
// Called by the repo's own cleanup, which stays the one place to look.
import { db } from '../portal';
import { dropVideoFromAssignments } from './assignments';
import { forgetReportsOn } from './commentReports';
import { digestForget } from './digestStore';
import { myNotesKey } from './myNotes';
import { dropVideoFromSeries } from './seriesStore';
import { dropSpokenRefs, forgetFixes } from './transcriptFixes';
import { forgetRetention, watchedKey } from './watchedStore';

// Best-effort, like the rest of a video's cleanup. Viewers' private notes on it
// are left: they belong to the viewer, and are listed without the video.
export async function forgetVideoFeatures(guid) {
  await Promise.allSettled([
    dropVideoFromSeries(guid),
    dropVideoFromAssignments(guid),
    forgetRetention(guid),
    forgetFixes(guid),
    forgetReportsOn(guid),
    dropSpokenRefs(guid),
  ]);
}

// Throws on failure, so a removal never claims to have deleted what it did not.
export async function forgetViewerFeatures(email) {
  await db().del(watchedKey(email), myNotesKey(email));
  await digestForget(email);
}
