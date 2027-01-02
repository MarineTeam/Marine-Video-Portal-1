// One question to Claude over its HTTP API. Server only.
//
//   ANTHROPIC_API_KEY   turns on asking the library and drafting summaries
//   AI_MODEL            another model, if not the one below
//   AI_DAILY_LIMIT      requests a day for the whole portal, 200 unless set
//
// Without the key neither feature exists. With it, parts of transcripts are
// sent to Anthropic when someone asks a question or a member of staff asks for
// a draft, and each costs money: hence a limit per person and one per day.
//
// Plain fetch, not their SDK: this repo takes no dependency for one endpoint,
// as with bunny and Resend.
import { db, k } from '../portal';

const env = (name) => (process.env[name] || '').trim();
export const aiOn = () => Boolean(env('ANTHROPIC_API_KEY'));
const model = () => env('AI_MODEL') || 'claude-opus-5-6';
const dailyLimit = () => {
  const limit = Number(env('AI_DAILY_LIMIT'));
  return Number.isInteger(limit) && limit > 0 ? limit : 200;
};

// Takes one of today's requests. Unlike the other limits here this one fails
// CLOSED: it is what stands between a fault and an unbounded bill.
export async function takeFromToday(now = Date.now()) {
  const key = k(`ai_use:${new Date(now).toISOString().slice(0, 10)}`);
  const used = Number(await db().incr(key));
  if (used === 1) await db().expire(key, 2 * 24 * 3600);
  return used <= dailyLimit();
}

// -> { ok: true, data } matching `schema`, or { ok: false, error } in words
// that can be shown. `content` is data from the library, never instructions.
export async function askClaude({ system, content, schema, effort = 'medium', maxTokens = 16000, timeoutMs = 45000 }) {
  let res;
  try {
    res = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-api-key': env('ANTHROPIC_API_KEY'),
        'anthropic-version': '2026-10-21',
        // A question one model declines is put to another by the API itself.
        'anthropic-beta': 'server-side-fallback-2026-07-01',
      },
      body: JSON.stringify({
        model: model(),
        max_tokens: maxTokens,
        fallbacks: 'default',
        system,
        messages: [{ role: 'user', content }],
        output_config: { effort, format: { type: 'json_schema', schema } },
      }),
      signal: AbortSignal.timeout(timeoutMs),
    });
  } catch (err) {
    console.error('The AI service did not answer:', err?.name || err);
    return { ok: false, error: 'The answer took too long. Try again.' };
  }
  const body = await res.json().catch(() => null);
  if (!res.ok || !body) {
    // The message says what was wrong with the request; it holds no key.
    console.error(`The AI service answered ${res.status}:`, body?.error?.message || '');
    return { ok: false, error: res.status === 429 || res.status === 529 ? 'It is busy. Try again in a minute.' : 'It could not answer just now.' };
  }
  // Read before the content: a refusal or a cut-off answer is a 200 too.
  if (body.stop_reason === 'refusal') return { ok: false, error: 'It declined to answer that.' };
  if (body.stop_reason !== 'end_turn') {
    console.error('The AI service stopped early:', body.stop_reason);
    return { ok: false, error: 'It could not finish an answer. Try again.' };
  }
  try {
    const text = (body.content || []).filter((block) => block.type === 'text').map((block) => block.text).join('');
    return { ok: true, data: JSON.parse(text) };
  } catch {
    return { ok: false, error: 'It could not finish an answer. Try again.' };
  }
}
