// What the features here keep about a video or a person, deleted with it.
// Called by the repo's own cleanup, which stays the one place to look.
import { db } from '../portal';
import { dropVideoFromAssignments } from './assignments';
import { forgetReportsOn } from './commentReports';
import { dropVideoFromCourses, forgetCourseWork } from './courses';
import { digestForget } from './digestStore';
import { forgetGroupMember, listSpaces } from './groupSpaces';
import { forgetHandouts } from './handouts';
import { forgetLanguage } from './languageStore';
import { forgetAudio } from './listening';
import { forgetLiveMember } from './liveExtras';
import { dropRecording } from './liveStore';
import { forgetAsker } from './liveAsk';
import { myNotesKey } from './myNotes';
import { forgetPlanReader } from './plans';
import { forgetPlaylists } from './playlists';
import { forgetPrepared } from './prepare';
import { dropVideoFromSeries } from './seriesStore';
import { forgetAttendee } from './signups';
import { forgetSummary } from './summaries';
import { forgetTags } from './tags';
import { forgetTogether } from './together';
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
    forgetHandouts(`v:${guid}`),
    forgetTags(guid),
    dropVideoFromCourses(guid),
    dropRecording(guid),
    forgetSummary(guid),
    forgetAudio(guid),
    forgetPrepared(guid),
  ]);
}

// Throws on failure, so a removal never claims to have deleted what it did not.
export async function forgetViewerFeatures(email) {
  await db().del(watchedKey(email), myNotesKey(email));
  await digestForget(email);
  await forgetLanguage(email);
  await forgetCourseWork(email);
  await forgetGroupMember(email);
  await forgetLiveMember(email);
  await forgetPlaylists(email);
  await forgetPlanReader(email);
  await forgetAttendee(email);
  await forgetAsker(email);
  await forgetTogether(email, Object.keys(await listSpaces()));
}
