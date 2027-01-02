// Transcripts in other languages, and the captions inside the player
// (lib/features/captionWork.js).
//
//   GET ?video=...                 -> { title, original, languages, offered, ai }
//   GET ?video=...&draft=es        -> { lines: [{ original, text }] }
//   POST { video, from, to }       -> { done, total }   translate the next piece
//   POST { video, save: 'es', edits } -> { inPlayer }
//   POST { video, discard: 'es' }  -> { ok }
//   POST { video, send: 'en' }     -> { ok }   put a transcript, corrections and
//                                     all, into the player in place of its own
import { allowHourly, anyVideo, audit, requireStaffCtx, saveTranscriptLanguages, transcriptCues, transcriptLanguages } from '../../../lib/portal';
import { aiOn, takeFromToday } from '../../../lib/features/ai';
import {
  CAPTION_LANGUAGES,
  draftOf,
  dropDraft,
  isCaptionLanguage,
  saveTranslation,
  sendToPlayer,
  translateNext,
} from '../../../lib/features/captionWork';
import { allowMethods, attempt, text } from '../../../lib/features/http';
import { withMonitorApi } from '../../../lib/monitor';

export const config = { maxDuration: 60 };

async function handler(req, res) {
  const staff = await requireStaffCtx(req, res, 'videosManage');
  if (!staff) return;
  if (!allowMethods(req, res, ['GET', 'POST'])) return;
  await attempt(res, 'Could not update the captions', async () => {
    const body = req.method === 'POST' ? req.body || {} : req.query;
    const video = await anyVideo(text(body.video));
    if (!video || !staff.videoAllowed(video)) return res.status(404).json({ error: 'Not found' });
    const languages = await transcriptLanguages(video.guid);
    if (req.method === 'GET') {
      const lang = text(body.draft);
      if (!lang) {
        return res.json({
          title: video.title,
          transcript: (await transcriptCues(video.guid)).length > 0,
          original: languages.default,
          languages: languages.all,
          offered: CAPTION_LANGUAGES,
          ai: aiOn(),
        });
      }
      const [draft, cues] = await Promise.all([draftOf(video.guid, lang), transcriptCues(video.guid)]);
      if (!draft) return res.status(404).json({ error: 'There is no draft in that language' });
      return res.json({
        total: cues.length,
        lines: draft.lines.map((line, i) => ({ at: cues[i]?.start || 0, original: cues[i]?.text || '', text: line })),
      });
    }

    if (body.discard !== undefined) {
      await dropDraft(video.guid, text(body.discard));
      return res.json({ ok: true });
    }
    if (body.save !== undefined) {
      const lang = text(body.save);
      if (!isCaptionLanguage(lang) || lang === languages.default) return res.status(400).json({ error: 'Choose a language' });
      const saved = await saveTranslation(video.guid, lang, body.edits);
      if (!saved.ok) return res.status(409).json({ error: saved.error });
      await audit(staff.email, 'captions.translate', `${video.title}: ${lang}`);
      return res.json({ inPlayer: saved.inPlayer });
    }
    if (body.send !== undefined) {
      const lang = text(body.send);
      if (!isCaptionLanguage(lang)) return res.status(400).json({ error: 'Choose a language' });
      // With no language recorded, the one named here is the one it is in.
      if (!languages.all.length) await saveTranscriptLanguages(video.guid, lang, [lang]);
      else if (!languages.all.includes(lang)) return res.status(404).json({ error: 'No transcript in that language' });
      const cues = await transcriptCues(video.guid, lang);
      if (!cues.length) return res.status(404).json({ error: 'This video has no transcript' });
      if (!(await sendToPlayer(video.guid, lang, cues))) return res.status(502).json({ error: 'The player did not take them. Try again.' });
      await audit(staff.email, 'captions.send', `${video.title}: ${lang}`);
      return res.json({ ok: true });
    }

    const from = languages.default || text(body.from);
    const to = text(body.to);
    if (!aiOn()) return res.status(409).json({ error: 'Translating is not set up yet' });
    if (!isCaptionLanguage(from) || !isCaptionLanguage(to) || from === to) return res.status(400).json({ error: 'Choose two different languages' });
    if (!(await allowHourly('captions', staff.email, 200)) || !(await takeFromToday())) {
      return res.status(429).json({ error: 'That is the limit for now. What is done is kept: continue later.' });
    }
    const result = await translateNext(video, { from, to });
    return result.ok ? res.json({ done: result.done, total: result.total }) : res.status(502).json({ error: result.error });
  });
}

export default withMonitorApi(handler);
