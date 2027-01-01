import { DEFAULT_SITE_NAME } from './branding';
import { getSiteName } from './brandingStore';
// Transactional email via Resend (https://resend.com) — used to deliver private
// share links to their recipient, and to re-send an existing link on demand.
//
// The whole feature is INERT unless RESEND_API_KEY is set: mailEnabled() is false,
// sendShareEmail() no-ops and returns false, so a deployment without email
// configured behaves exactly as before (the admin just copies the link by hand).
// This mirrors the opt-in/inert posture of push (lib/push.js) and Sentry.
//
// We call Resend's REST API directly with fetch — no SDK dependency, and nothing
// is constructed at module load, so `next build` and CI (dummy env) are unaffected.

const RESEND_ENDPOINT = 'https://api.resend.com/emails';

export function mailEnabled() {
  return Boolean((process.env.RESEND_API_KEY || '').trim());
}

function fromAddress(siteName) {
  // Resend requires a verified sender. `onboarding@resend.dev` works out of the
  // box for the account owner while a custom domain is being verified.
  // MAIL_FROM still wins when set; otherwise the display name follows the
  // admin-configured portal name.
  const configured = (process.env.MAIL_FROM || '').trim();
  if (configured) return configured;
  return `${siteName || DEFAULT_SITE_NAME} <onboarding@resend.dev>`;
}

function escapeHtml(s) {
  return String(s || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

// Build the subject/html/text for a share-links email. `items` is one or more
// { title, watchUrl } pairs — a bulk share sends ONE email per recipient
// listing only the links meant for them, never anyone else's. Titles are
// attacker-influenceable (they're video titles), so they're HTML-escaped
// before they go anywhere near the markup body.
function shareLinksEmail({ items, expiresInHours, siteName }) {
  const hrs = Number(expiresInHours) || 72;
  const single = items.length === 1;
  const subject = single
    ? (items[0].title ? `You've been sent "${items[0].title}"` : "You've been sent a private video")
    : `You've been sent ${items.length} private videos`;
  const heading = single
    ? (escapeHtml(items[0].title) || 'A private video has been shared with you')
    : `${items.length} private videos have been shared with you`;

  const rows = items
    .map(
      ({ title, watchUrl }) => `
      <tr>
        <td style="padding:10px 0;border-bottom:1px solid #1f2937;">
          <a href="${watchUrl}" style="display:inline-block;background:#2563eb;color:#fff;text-decoration:none;padding:10px 16px;border-radius:8px;font-weight:600;font-size:14px;">
            ${escapeHtml(title) || 'Watch video'}
          </a>
          <div style="margin-top:8px;font-size:12.5px;word-break:break-all;"><a href="${watchUrl}" style="color:#60a5fa;">${watchUrl}</a></div>
        </td>
      </tr>`
    )
    .join('');

  const html = `<!doctype html>
<html>
  <body style="margin:0;background:#070b14;font-family:-apple-system,Segoe UI,Roboto,Helvetica,Arial,sans-serif;color:#e5e7eb;">
    <div style="max-width:480px;margin:0 auto;padding:32px 24px;">
      <h1 style="font-size:18px;margin:0 0 16px;">${heading}</h1>
      <p style="margin:0 0 20px;line-height:1.5;color:#cbd5e1;">
        ${single ? 'Someone shared a private video with you' : 'Someone shared these private videos with you'} on ${escapeHtml(siteName)}.
        Open a link below and sign in with <strong>this email address</strong> to watch.
      </p>
      <table style="width:100%;border-collapse:collapse;margin:0 0 24px;">${rows}</table>
      <p style="margin:0;font-size:12px;color:#64748b;">${single ? 'This link expires' : 'These links expire'} in about ${hrs} hours and ${single ? 'only works' : 'only work'} for the email address ${single ? 'it was' : 'they were'} sent to.</p>
    </div>
  </body>
</html>`;

  const text =
    `${single ? (items[0].title ? `You've been sent "${items[0].title}"` : "You've been sent a private video") : `You've been sent ${items.length} private videos`}\n\n` +
    `Open a link below and sign in with this email address to watch on ${siteName}:\n\n` +
    items.map(({ title, watchUrl }) => `${title || 'Watch video'}: ${watchUrl}`).join('\n') +
    `\n\n${single ? 'This link expires' : 'These links expire'} in about ${hrs} hours and ${single ? 'only works' : 'only work'} for the email address ${single ? 'it was' : 'they were'} sent to.`;

  return { subject, html, text };
}

async function send({ to, subject, html, text, siteName, headers }) {
  try {
    const res = await fetch(RESEND_ENDPOINT, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${(process.env.RESEND_API_KEY || '').trim()}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ from: fromAddress(siteName), to: [to], subject, html, text, ...(headers ? { headers } : {}) }),
    });
    return res.ok;
  } catch (e) {
    return false;
  }
}

// One message whose body the caller has already built AND escaped (the weekly
// digest). `headers` are message headers (List-Unsubscribe), not HTTP ones.
// Best-effort like every send here: true only if Resend accepted it.
export async function sendMail({ to, subject, html, text, headers }) {
  if (!mailEnabled() || !to) return false;
  return send({ to, subject, html, text, headers, siteName: await getSiteName() });
}

// Best-effort send: never throws, returns true only if Resend accepted the message.
// Callers should treat a false result as "email not delivered" (the link still
// exists and can be copied/resent), never as a fatal error.
// `items` is an array of { title, watchUrl } — all destined for the single `to` recipient.
export async function sendShareLinksEmail({ to, items, expiresInHours }) {
  if (!mailEnabled() || !to || !Array.isArray(items) || items.length === 0) return false;
  const siteName = await getSiteName();
  return send({ to, siteName, ...shareLinksEmail({ items, expiresInHours, siteName }) });
}

// Convenience wrapper for the single video / single recipient case.
export async function sendShareEmail({ to, watchUrl, title, expiresInHours }) {
  return sendShareLinksEmail({ to, items: [{ title, watchUrl }], expiresInHours });
}

// Build the subject/html/text for a consolidated bundle email: one recipient,
// all of their CURRENTLY active links in one place, plus a link to the
// bundle page where they can browse everything with a single sign-in. Sent
// once a recipient has 2+ active links (see lib/shareBundle.js) instead of a
// new standalone email per share action.
function bundleEmail({ bundleUrl, items, expiresInHours, siteName }) {
  const hrs = Number(expiresInHours) || 72;
  const subject = `You have ${items.length} private videos`;
  const rows = items
    .map(
      ({ title, watchUrl }) => `
      <tr>
        <td style="padding:8px 0;border-bottom:1px solid #1f2937;font-size:14px;">
          <a href="${watchUrl}" style="color:#e5e7eb;text-decoration:none;">${escapeHtml(title) || 'Watch video'}</a>
        </td>
      </tr>`
    )
    .join('');

  const html = `<!doctype html>
<html>
  <body style="margin:0;background:#070b14;font-family:-apple-system,Segoe UI,Roboto,Helvetica,Arial,sans-serif;color:#e5e7eb;">
    <div style="max-width:480px;margin:0 auto;padding:32px 24px;">
      <h1 style="font-size:18px;margin:0 0 16px;">${items.length} private videos have been shared with you</h1>
      <p style="margin:0 0 20px;line-height:1.5;color:#cbd5e1;">
        Sign in once with <strong>this email address</strong> to see everything shared with you in one place on ${escapeHtml(siteName)}.
      </p>
      <p style="margin:0 0 24px;">
        <a href="${bundleUrl}" style="display:inline-block;background:#2563eb;color:#fff;text-decoration:none;padding:12px 20px;border-radius:8px;font-weight:600;">View your videos</a>
      </p>
      <table style="width:100%;border-collapse:collapse;margin:0 0 20px;">${rows}</table>
      <p style="margin:0;font-size:12px;color:#64748b;">Links expire in about ${hrs} hours (individually — check the page for exact times) and only work for the email address they were sent to.</p>
    </div>
  </body>
</html>`;

  const text =
    `${items.length} private videos have been shared with you on ${siteName}\n\n` +
    `Sign in with this email address to see everything in one place:\n${bundleUrl}\n\n` +
    `Individual links:\n` +
    items.map(({ title, watchUrl }) => `${title || 'Watch video'}: ${watchUrl}`).join('\n') +
    `\n\nLinks expire in about ${hrs} hours and only work for the email address they were sent to.`;

  return { subject, html, text };
}

// Tells an admin that someone asked for access. Plain and short on purpose —
// it is a nudge to go and look at the Access tab, not a place to action the
// request from (approving needs a capability check, which an email link can't
// carry).
//
// `note` is free text typed by a signed-in stranger: lib/accessRequests.js
// already clamps it and strips control characters, and it is escaped here too
// so neither is the only line of defence.
export async function sendAccessRequestEmail({ to, requesterEmail, note, adminUrl }) {
  if (!mailEnabled() || !to || !requesterEmail) return false;
  const siteName = await getSiteName();
  const subject = `Access request from ${requesterEmail}`;

  const html = `<!doctype html>
<html>
  <body style="margin:0;background:#070b14;font-family:-apple-system,Segoe UI,Roboto,Helvetica,Arial,sans-serif;color:#e5e7eb;">
    <div style="max-width:480px;margin:0 auto;padding:32px 24px;">
      <h1 style="font-size:18px;margin:0 0 16px;">Someone asked for access to ${escapeHtml(siteName)}</h1>
      <p style="margin:0 0 12px;line-height:1.5;color:#cbd5e1;"><strong>${escapeHtml(requesterEmail)}</strong></p>
      ${note ? `<p style="margin:0 0 20px;padding:12px 14px;background:rgba(255,255,255,0.06);border-radius:8px;line-height:1.5;color:#cbd5e1;white-space:pre-wrap;">${escapeHtml(note)}</p>` : ''}
      <p style="margin:0 0 24px;">
        <a href="${adminUrl}" style="display:inline-block;background:#2563eb;color:#fff;text-decoration:none;padding:12px 20px;border-radius:8px;font-weight:600;">Review in the admin panel</a>
      </p>
      <p style="margin:0;font-size:12px;color:#64748b;">Approving adds them to the approved viewers. You can also deny the request.</p>
    </div>
  </body>
</html>`;

  const text =
    `${requesterEmail} asked for access to ${siteName}\n\n` +
    (note ? `Their note:\n${note}\n\n` : '') +
    `Review it here: ${adminUrl}\n`;

  return send({ to, siteName, subject, html, text });
}

export async function sendBundleEmail({ to, bundleUrl, items, expiresInHours }) {
  if (!mailEnabled() || !to || !bundleUrl || !Array.isArray(items) || items.length === 0) return false;
  const siteName = await getSiteName();
  return send({ to, siteName, ...bundleEmail({ bundleUrl, items, expiresInHours, siteName }) });
}
