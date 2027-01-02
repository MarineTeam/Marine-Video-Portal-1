// Questions and polls at an event (lib/features/liveAsk.js).
//
//   GET ?event=...                        -> { questions, polls, host }
//   POST { event, text, unnamed }         ask
//   POST { event, question, vote }        vote for one, or take the vote back
//   POST { event, poll, option }          answer a poll; an answer stays
//   DELETE ?event=...&question=...        one's own, or any for a host
//
// For whoever runs it (the capability to moderate comments):
//   POST { event, question, state }       'open', 'answered' or 'hidden'
//   POST { event, newPoll: { question, options } }
//   POST { event, poll, open }            close or reopen
//   DELETE ?event=...&poll=...
import { allowHourly, audit, requireViewerCtx, sessionDisplayName } from '../../lib/portal';
import { allowMethods, attempt, text } from '../../lib/features/http';
import { isFor, phaseOf } from '../../lib/features/live';
import {
  answerPoll,
  askAt,
  asking,
  dropPoll,
  dropQuestion,
  openPoll,
  pollAt,
  questionAt,
  setPollOpen,
  setQuestion,
  voteFor,
} from '../../lib/features/liveAsk';
import { moderates } from '../../lib/features/liveExtras';
import { getEvent } from '../../lib/features/liveStore';
import { withMonitorApi } from '../../lib/monitor';

async function handler(req, res) {
  const ctx = await requireViewerCtx(req, res);
  if (!ctx) return;
  if (!allowMethods(req, res, ['GET', 'POST', 'DELETE'])) return;
  await attempt(res, 'Could not load the questions', async () => {
    const source = req.method === 'POST' ? req.body || {} : req.query;
    const event = await getEvent(text(source.event));
    if (!event || !event.questions || !isFor(event, ctx) || phaseOf(event) === 'over') {
      return res.status(404).json({ error: 'Not found' });
    }
    const host = await moderates(ctx);
    if (req.method === 'GET') return res.json({ ...(await asking(event.id, { email: ctx.email, host })), host });

    const done = () => res.json({ ok: true });
    const missing = () => res.status(404).json({ error: 'Not found' });
    const question = source.question ? await questionAt(event.id, text(source.question)) : null;
    const poll = source.poll ? await pollAt(event.id, text(source.poll)) : null;

    if (req.method === 'DELETE') {
      if (question && (host || question.email === ctx.email)) {
        await dropQuestion(event.id, question.id);
        if (question.email !== ctx.email) await audit(ctx.email, 'live.question.delete', event.title);
        return done();
      }
      if (!poll || !host) return missing();
      await dropPoll(event.id, poll);
      return done();
    }

    if (source.newPoll) {
      if (!host) return missing();
      const made = await openPoll(event.id, source.newPoll);
      return made.ok ? done() : res.status(400).json({ error: made.error });
    }
    if (source.poll !== undefined) {
      if (!poll) return missing();
      if (typeof source.open === 'boolean') {
        if (!host) return missing();
        await setPollOpen(event.id, poll, source.open);
        return done();
      }
      if (!poll.open) return res.status(409).json({ error: 'That poll has closed' });
      return (await answerPoll(event.id, poll, ctx.email, source.option)) ? done() : res.status(400).json({ error: 'Choose an answer' });
    }
    if (source.question !== undefined) {
      if (!question || (question.state === 'hidden' && !host)) return missing();
      if (source.state !== undefined) {
        if (!host || !['open', 'answered', 'hidden'].includes(source.state)) return missing();
        await setQuestion(event.id, question, source.state);
        return done();
      }
      await voteFor(event.id, question.id, ctx.email, source.vote === true);
      return done();
    }
    if (!(await allowHourly('livequestion', ctx.email, 10))) {
      return res.status(429).json({ error: 'That is a lot of questions. Wait a little and go again.' });
    }
    const name = source.unnamed === true ? '' : await sessionDisplayName(req, res, ctx.email);
    const asked = await askAt(event.id, { email: ctx.email, name, text: source.text });
    return asked.ok ? done() : res.status(400).json({ error: asked.error });
  });
}

export default withMonitorApi(handler);
