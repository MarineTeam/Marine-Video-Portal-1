// A series that is a course, for one viewer.
//
//   GET ?series=...            -> { course } (null when it is not one)
//   GET ?series=...&video=...  -> { questions } without their answers
//   GET ?certificate=...       -> { certificate } its holder's, or for staff
//                                 who may read the viewer list
//   POST { series, video, answers } -> { score, total, passed, wrong }
//   POST { series, name }           -> { certificate } once it is complete
import { allowHourly, requireViewerCtx, staffCtxForEmail, visibleVideos } from '../../lib/portal';
import { allowMethods, attempt, text } from '../../lib/features/http';
import {
  courseFor,
  getCertificate,
  getCourse,
  giveCertificate,
  listCertificates,
  markQuiz,
  questionsFor,
  recordResult,
  resultsOf,
} from '../../lib/features/courses';
import { seriesFor } from '../../lib/features/series';
import { getSeries } from '../../lib/features/seriesStore';
import { cleanLine } from '../../lib/features/util';
import { watchingOf } from '../../lib/features/watchedStore';
import { withMonitorApi } from '../../lib/monitor';

const shownAs = ({ id, name, title, at }) => ({ id, name, title, at });

async function handler(req, res) {
  const ctx = await requireViewerCtx(req, res);
  if (!ctx) return;
  if (!allowMethods(req, res, ['GET', 'POST'])) return;
  await attempt(res, 'Could not load the course', async () => {
    const notFound = () => res.status(404).json({ error: 'Not found' });
    const asked = text(req.query.certificate);
    if (req.method === 'GET' && asked) {
      const certificate = await getCertificate(asked);
      if (!certificate) return notFound();
      if (certificate.email !== ctx.email) {
        const staff = ctx.staff ? await staffCtxForEmail(ctx.email) : null;
        if (!staff || staff.scoped || !staff.can('viewersRead')) return notFound();
      }
      return res.json({ certificate: shownAs(certificate) });
    }

    const from = req.method === 'GET' ? req.query : req.body || {};
    const series = await getSeries(text(from.series));
    if (!series) return notFound();
    const [course, { videos }, watching, results] = await Promise.all([
      getCourse(series.id),
      visibleVideos(ctx),
      watchingOf(ctx.email),
      resultsOf(ctx.email),
    ]);
    const shown = seriesFor(series, new Map(videos.map((v) => [v.guid, v])), watching.finished);
    if (!shown) return notFound();
    const guid = text(from.video);
    const quiz = shown.videos.some((v) => v.guid === guid) ? course?.quizzes[guid] : null;
    if (guid && !quiz) return notFound();

    if (req.method === 'GET') {
      if (guid) return res.json({ questions: questionsFor(quiz) });
      if (!course) return res.json({ course: null });
      const mine = (await listCertificates()).find((c) => c.email === ctx.email && c.seriesId === series.id);
      return res.json({ course: { ...courseFor(course, shown, results), certificate: mine ? shownAs(mine) : null } });
    }

    if (!course) return notFound();
    if (!(await allowHourly('course', ctx.email, 60))) {
      return res.status(429).json({ error: 'Too many tries. Wait a little and go again.' });
    }
    if (guid) {
      const result = markQuiz(quiz, req.body.answers, course.passMark);
      await recordResult(ctx.email, series.id, guid, result);
      return res.json(result);
    }
    if (!courseFor(course, shown, results).complete) return res.status(409).json({ error: 'The course is not finished yet' });
    const name = cleanLine(req.body.name, 80);
    if (!name) return res.status(400).json({ error: 'Type the name to put on it' });
    return res.json({
      certificate: shownAs(await giveCertificate({ email: ctx.email, name, seriesId: series.id, title: series.title })),
    });
  });
}

export default withMonitorApi(handler);
