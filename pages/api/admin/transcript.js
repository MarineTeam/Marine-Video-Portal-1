// Correcting what a transcript misheard.
//
//   GET ?video=...&lang=...  -> { languages, lang, cues }
//   POST { video, lang, edits: [{ index, from, to }] } -> { changed }
//   POST { video, lang, find, replacement, preview }   -> { changed, sample }
//
// Only the words of a line change, never its timing. Corrections are remembered
// and put back if the transcript is fetched again
// (lib/features/transcriptFixes.js). This corrects the portal's transcript and
// its search; the captions drawn inside the player are bunny's own copy.
import {
  anyVideo,
  audit,
  requireStaffCtx,
  saveTranscriptCues,
  transcriptCues,
  transcriptLanguages,
} from '../../../lib/portal';
import { allowMethods, attempt, text } from '../../../lib/features/http';
import {
  applyEdits,
  dropSpokenRefs,
  recordFixes,
  replaceEverywhere,
} from '../../../lib/features/transcriptFixes';
import { withMonitorApi } from '../../../lib/monitor';

async function handler(req, res) {
  const staff = await requireStaffCtx(req, res, 'videosManage');
  if (!staff) return;
  if (!allowMethods(req, res, ['GET', 'POST'])) return;
  await attempt(res, 'Could not update the transcript', async () => {
    const source = req.method === 'POST' ? req.body : req.query;
    const video = await anyVideo(text(source?.video));
    if (!video || !staff.videoAllowed(video)) return res.status(404).json({ error: 'Not found' });
    const languages = await transcriptLanguages(video.guid);
    const lang = text(source?.lang) || languages.default || null;
    if (lang && !languages.all.includes(lang)) return res.status(404).json({ error: 'No transcript in that language' });
    const cues = await transcriptCues(video.guid, lang);
    if (req.method === 'GET') return res.json({ title: video.title, languages: languages.all, lang, cues });

    if (!cues.length) return res.status(404).json({ error: 'This video has no transcript' });
    let edits;
    if (source?.find === undefined) {
      if (!Array.isArray(source?.edits)) return res.status(400).json({ error: 'Nothing to change' });
      edits = source.edits;
    } else {
      const find = text(source.find);
      if (!find) return res.status(400).json({ error: 'Type the words to replace' });
      const found = replaceEverywhere(cues, find, text(source.replacement));
      if (source.preview === true) return res.json({ changed: found.length, sample: found.slice(0, 5) });
      if (!found.length) return res.json({ changed: 0 });
      edits = found;
    }

    const result = applyEdits(cues, edits);
    if (result.error) return res.status(409).json({ error: result.error });
    if (!result.edits.length) return res.json({ changed: 0 });
    // The default track's corrections are filed without a language, as the
    // track itself is.
    const track = lang && lang !== languages.default ? lang : null;
    await recordFixes(video.guid, track, result.edits);
    await saveTranscriptCues(video.guid, lang, result.cues);
    await dropSpokenRefs(video.guid);
    await audit(staff.email, 'transcript.correct', `${video.guid}: ${result.edits.length} lines`);
    return res.json({ changed: result.edits.length });
  });
}

export default withMonitorApi(handler);
