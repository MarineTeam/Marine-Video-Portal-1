// Turning a series into a course.
//
//   GET                               -> { series: [{ id, title, videoIds, course }] }
//   GET ?report=<series id>           -> { people: [{ email, passed, certificateAt }], quizzes, left }
//   POST { series, passMark, quizzes } -> { ok }
//   DELETE ?series=...                -> { ok }  the series itself stays
//
// Needs the capability to manage videos, library-wide. The report names
// viewers, so it also needs the one to read the viewer list.
import { audit, listViewers, requireStaffCtx } from '../../../lib/portal';
import { allowMethods, attempt, text } from '../../../lib/features/http';
import { cleanCourse, deleteCourse, getCourse, listCertificates, listCourses, resultsOf, saveCourse } from '../../../lib/features/courses';
import { getSeries, listSeries } from '../../../lib/features/seriesStore';
import { inBatches } from '../../../lib/features/util';
import { withMonitorApi } from '../../../lib/monitor';

export const config = { maxDuration: 60 };
const MAX_PEOPLE = 1000;

async function handler(req, res) {
  const staff = await requireStaffCtx(req, res, 'videosManage', { unscoped: true });
  if (!staff) return;
  if (!allowMethods(req, res, ['GET', 'POST', 'DELETE'])) return;
  await attempt(res, 'Could not update the course', async () => {
    const report = text(req.query.report);
    if (req.method === 'GET' && !report) {
      const [series, courses] = await Promise.all([listSeries(), listCourses()]);
      return res.json({
        series: series.map(({ id, title, videoIds }) => ({ id, title, videoIds, course: courses[id] || null })),
        canReport: staff.can('viewersRead'),
      });
    }
    if (req.method === 'GET') {
      if (!staff.can('viewersRead')) return res.status(403).json({ error: 'Forbidden' });
      const course = await getCourse(report);
      if (!course) return res.status(404).json({ error: 'Not found' });
      const quizzes = Object.keys(course.quizzes);
      const [viewers, certificates] = await Promise.all([listViewers(), listCertificates()]);
      const held = new Map(certificates.filter((c) => c.seriesId === report).map((c) => [c.email, c.at]));
      const rows = await inBatches(viewers.slice(0, MAX_PEOPLE), 10, async ({ email }) => {
        const results = await resultsOf(email);
        const mine = quizzes.map((guid) => results[`${report}:${guid}`]).filter(Boolean);
        if (!mine.length && !held.has(email)) return null;
        return { email, passed: mine.filter((r) => r.passed).length, certificateAt: held.get(email) || null };
      });
      return res.json({
        people: rows.map((r) => r.value).filter(Boolean),
        quizzes: quizzes.length,
        left: Math.max(0, viewers.length - MAX_PEOPLE),
      });
    }
    const series = await getSeries(text(req.method === 'POST' ? req.body?.series : req.query.series));
    if (!series) return res.status(404).json({ error: 'That series no longer exists' });
    if (req.method === 'DELETE') {
      await deleteCourse(series.id);
      await audit(staff.email, 'course.delete', series.title);
      return res.json({ ok: true });
    }
    const cleaned = cleanCourse(req.body);
    if (!cleaned.ok) return res.status(400).json({ error: cleaned.error });
    await saveCourse(series.id, cleaned.course);
    await audit(staff.email, 'course.update', series.title);
    return res.json({ ok: true });
  });
}

export default withMonitorApi(handler);
