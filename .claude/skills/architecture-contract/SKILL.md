---
name: architecture-contract
description: The load-bearing design decisions, invariants, and known-weak points of the Marine Video Portal. Load this BEFORE designing any change, adding a route, page, dependency, or middleware, refactoring auth/Redis/signing code, responding to a security scanner finding, or questioning why something is built the way it is — it explains what each decision protects and exactly what breaks if you violate it.
---

# Architecture Contract — Marine Video Portal

This skill is the contract between you and the people who built this system. Every decision below is load-bearing: it was made for a reason, it has already survived at least one incident or security review, and violating it breaks something specific. Read the decision, the rationale, and the failure mode before touching related code.

The app: a private, invite-only video portal. Next.js 16 **Pages Router** + React 18, deployed on Vercel from GitHub `main` (MarineTeam/Marine-Video-Portal-1), bunny.net Stream for video, Auth0 for login (`@auth0/nextjs-auth0` v4, since 2026-09-24), Upstash Redis as the only mutable store. Repo root: `C:\Users\fs_of\OneDrive\Documents\GitHub\Marine-Video-Portal-1`.

## When NOT to use this skill

- **Pure styling or copy changes** — editing `styles/globals.css` colors, component layout, or UI text touches no invariant here (but if you touch the theme *system* — `lib/theme.js`, `pages/api/theme.js`, `pages/_document.js` — come back, see Decision 11).
- **You need the exact Bunny signing formula bytes or TUS header names** — use the sibling skill `bunny-reference`; this skill tells you the formulas are frozen and why, not how to re-derive them.
- **You need the Redis key or env-var dictionary** — use `config-and-data`.
- **You want the process gates for making a risky change** (review checklist, deploy sequencing) — use `change-control`.
- **You want the incident history behind an invariant** — use `failure-archaeology`.
- **You are remediating a listed weak point** — use `security-currency-campaign`; section C below only states the weak points, not the remediation plan.

---

## A. Load-bearing decisions

### 1. Pages Router, deliberately NOT App Router

**Decision.** The entire app is Pages Router (`pages/`, `getServerSideProps`, `pages/api/*`). There is no `app/` directory and no `middleware.js` (as of 2026-07-10).

**Why.** The project was born as a browser-only build — see `bunny-vercel-auth0-guide.md`, the founding doc, literally titled "Browser-Only Build": no local tooling, code written in the GitHub web editor, Vercel does the installs. Pages Router was the simple, well-trodden path. That accident became a security posture: many Next.js CVEs target the App Router (RSC payloads), middleware, or i18n routing — surface this app does not have. **14 Dependabot alerts are deferred on exactly this reachability analysis** (session record, 2026-07-10, maintainer-confirmed; `security-currency-campaign` owns the live count — re-verify there rather than trusting this number after any Next upgrade).

**Amended 2026-09-24 (the owner's decision): a sign-in-only `proxy.js`.** Next 16 is the only fix for the `postcss` advisory, Next 16 needs `@auth0/nextjs-auth0` v4, and v4 mounts its routes only from middleware — `proxy.js`, Next 16's name for it. The owner chose to take that. What keeps the original reasoning intact:
- **It is on a patched Next.** The 14 alerts deferred on "no middleware" were fixed by the Next 15 upgrade (2026-09-18); nothing is deferred on middleware's absence any more.
- **It makes no access decision.** `proxy.js` calls `auth0.middleware(request)` and nothing else: it serves `/api/auth/login`, `/logout`, `/callback` and `/auth/profile`, and refreshes rolling sessions. Every page and route still checks the session and role itself, so a request that skipped the proxy would meet the same checks. Never put a guard in it — see invariant below.
- **Nothing outside the repo changed.** `lib/auth0.js` keeps the v3 URLs (`/api/auth/*`, so the Auth0 dashboard's callback URL still matches) and reads the v3 env names (`AUTH0_ISSUER_BASE_URL`, `AUTH0_BASE_URL`). One visible effect: v4's session cookie has a new name, so everyone signs in once more after the deploy.
- **Still no `app/` directory**, and still no `i18n`, `next/image`, `next/script` or `rewrites()`.

**What breaks if violated.** Adding an `app/` directory, or any access decision to `proxy.js` — even an empty or "harmless" one — silently activates those code paths in the Next.js runtime, expands the attack surface, and invalidates the deferral rationale for all 14 alerts at once. Nobody will notice until the next audit. Do not add either casually; if you genuinely need them, treat it as a security decision requiring re-triage of every deferred alert (see `change-control`).

### 2. Access model = email string matching, and email_verified is NEVER checked

**Decision.** Four tiers, all keyed on lowercase email strings (roles and groups added 2026-08-30 — see Decision 13; custom roles replaced the fixed Admin / Manager tiers in v1.28.0; before 2026-08-30 there were two tiers plus shares, and `lib/auth.js`'s `isAdmin` was the only admin check):

| Tier | Source of truth | Check | Where |
|---|---|---|---|
| Owner | `ADMIN_EMAILS` env var (the always-wins floor) — every capability, Redis never read | `getAccess(email).owner` | `lib/roles.js` — the ONLY place that decides what a caller may do |
| Staff | Custom roles: `pvp:roles` (roleId → name + capabilities) and `pvp:user_roles` (email → roleIds); the union of a person's roles. Old `pvp:role_admins` / `pvp:role_managers` grants are read as a fallback until migrated | `requireCapability(req, res, cap)`, `hasCapability`, `isStaffUser` (holds ≥ 1 capability) | `lib/roles.js`, catalog in `lib/capabilities.js` |
| Approved viewer | Redis set `pvp:approved_viewers`, narrowed by group grants | `redis.sismember(k('approved_viewers'), email)` then `resolveAccess(email)` | `pages/api/videos.js`, `pages/api/collections.js`, `pages/api/progress.js`, `pages/watch/video/[id].js` |
| Share recipient | Share record in Redis (`share:{id}`) | exact match `share.email !== session.user.email.toLowerCase()` | `pages/watch/[shareId].js` |

`lib/auth.js`'s `isAdmin(email)` still exists and still means exactly one thing — "is this email in `ADMIN_EMAILS`". It is the floor primitive `lib/roles.js` consumes, not a second admin check. Nothing outside `lib/roles.js` should call it.

**Amended 2026-08-31 (Decision 14).** The "`email_verified` is NEVER checked" invariant below is superseded: it may now be enforced, but only through the opt-in, staff-exempt, fail-open mechanism in `lib/verification.js`. The underlying fact that produced the original invariant is unchanged — this tenant has no mail server, so the claim is `false` for effectively every account, and enabling enforcement without reading the blast-radius panel first will lock out every viewer it counts.

**Why.** The portal is invite-only for a small known audience; email strings the admin typed are the natural identity. **INVARIANT: `email_verified` is never checked anywhere.** The Auth0 tenant has no mail server, so `email_verified` is `false` for every account; enforcing it locks out everyone including admins (session record, 2026-07-10, maintainer-confirmed). The self-registration risk this leaves open (anyone could sign up claiming any email) is mitigated one layer up: **Auth0 sign-ups are disabled** at the tenant (tenant setting, documented in `README.md`).

**What breaks if violated.** Add an `email_verified` check → total lockout, every user, immediately. Add a second admin-check mechanism → the two drift and one becomes a bypass. Re-enable Auth0 sign-ups without adding email verification infrastructure → anyone can mint an account for an email on a share link.

### 3. Defense in depth on /admin: server gate PLUS per-route 403s

**Decision.** Two independent layers, both mandatory:

1. `getServerSideProps` in `pages/admin.js` — no session → redirect to login; session but no capability → redirect to `/`. A plain viewer never receives the admin UI shell HTML/JS.
2. Every one of the 18 routes in `pages/api/admin/*` (as of 2026-08-30) independently calls `requireCapability(req, res, '<capability>')` and returns 403 `Forbidden`. Hiding a tab or section in the UI is presentation only — the route behind it re-checks.

**Why.** Either layer alone has a known failure mode: client-only gating ships the admin bundle to attackers and trusts the browser; API-only gating means a future refactor of the page could leak admin data through props. The API layer is the real security boundary; the page gate stops UI enumeration.

**What breaks if violated.** Remove the page gate → logged-in non-admins load the full admin interface and probe every endpoint. Remove or forget a per-route check → that route is open to any logged-in user, because nothing else protects `pages/api/*`. Any refactor of `pages/admin.js` or any new file in `pages/api/admin/` must preserve BOTH layers.

### 4. Three exact signing formulas in lib/bunny.js — vendor contracts, frozen

**Decision.** `lib/bunny.js` implements three token formulas. They are byte-exact contracts with bunny.net. Never alter the algorithm, input concatenation order, output encoding, or time unit:

| Purpose | Formula | Encoding | Notes |
|---|---|---|---|
| TUS upload auth (`signTusUpload`) | `SHA256(libraryId + apiKey + expires + videoId)` | hex | `expires` = Unix timestamp in **SECONDS** |
| Embed view token (`signVideoToken` / `getEmbedUrl`) | `SHA256(BUNNY_TOKEN_AUTH_KEY + videoId + expires)` | hex | appended to `iframe.mediadelivery.net` embed URLs |
| Thumbnail CDN token (`getThumbnailUrl`) | `SHA256(key + path + expires)` | base64url (`+`→`-`, `/`→`_`, `=` stripped) | key = `BUNNY_CDN_TOKEN_KEY`, falling back to `BUNNY_TOKEN_AUTH_KEY` |

**Why.** These are bunny.net's URL Token Authentication and TUS presigning schemes — the server on the other end recomputes the exact same hash. Two hard-won details are baked in: (a) the TUS presigner and the thumbnail-CDN signer `.trim()` their env values, because a stray newline in a Vercel env var is silently dropped from the `AccessKey` HTTP header (so plain API calls keep working) but corrupts the SHA256 input → TUS returns 401 with no useful error. (The embed-view-token signer `signVideoToken` does not trim `BUNNY_TOKEN_AUTH_KEY`, and does not need to.) That was the TUS 401 saga, fixed in commit `8e81183` ("Fix TUS upload 401: revert to seconds expiry, trim env values"). (b) TUS expiry is seconds, not milliseconds — same commit.

**Three formulas, more than three call sites.** The CDN-path formula (row 3) is used by
`getThumbnailUrl`, by `getVideoFileUrl` (podcast media) and by `fetchCaptionVtt`
(transcripts), each with its own byte-identical copy. That duplication is deliberate and
is NOT to be refactored into a shared signer — see `failure-archaeology` entry 6 for the
reasoning and the date it was decided.

**CodeQL false positive on record.** CodeQL flags these as "use of a broken or weak cryptographic hashing algorithm on passwords." They are not password hashes; they are vendor-mandated URL token formats. The finding is dismissed with rationale on record — do not "fix" them with bcrypt/HMAC-SHA512/etc., which breaks the vendor contract outright. **Each call site raises its own alert**, so adding a feature that signs a CDN path adds an alert to dismiss; that is expected and is not a reason to change the code.

**What breaks if violated.** Any deviation — reordered concatenation, milliseconds, un-trimmed input, different digest or encoding — produces tokens Bunny rejects: uploads 401, videos won't play, thumbnails 403. Failures are silent and total.

### 5. Uploads go browser → Bunny directly via TUS

**Decision.** Video bytes never pass through this app's servers. `pages/api/admin/upload.js` only (a) creates the empty video record via `createVideo()` and (b) returns a signed TUS authorization (`signTusUpload`). The browser (`pages/admin.js`, dynamic-importing `tus-js-client`) then streams the file to `https://video.bunnycdn.com/tusupload` with headers `AuthorizationSignature`, `AuthorizationExpire`, `VideoId`, `LibraryId`.

**Why.** Vercel serverless function bodies cap at ~4.5MB — proxying video uploads is impossible on this platform. The presigning split also keeps `BUNNY_API_KEY` server-side forever: the browser only ever sees a time-limited signature scoped to one videoId.

**What breaks if violated.** Route uploads through an API route → hard failure on any real video file (body too large). Send the API key to the browser to "simplify" → full library takeover by any admin-page visitor (and the key is in every browser devtools trace).

### 6. Redis is the single mutable store; every key goes through k()

**Decision.** All mutable state (viewers, shares, order, theme, progress, audit, settings, rate-limit counters) lives in one Upstash Redis, and every key is built with `k(key)` from `lib/redis.js`, which applies the `pvp:` prefix. The rate limiter passes `prefix: k('rl')` for the same reason (`lib/ratelimit.js`).

**Why.** One prefix namespaces the app inside a possibly-shared Redis and makes every key greppable/migratable as a unit. Raw-key access is a bug by definition: it either misses existing data (reads) or creates orphan keys outside the namespace (writes).

**What breaks if violated.** A raw `redis.get('approved_viewers')` silently reads an empty/wrong key → viewers appear unapproved; raw writes create data no other code can find. Both fail without errors.

### 7. Video ordering: unordered videos float to the TOP, newest first

**Decision.** `applyOrder(videos, order)` in `lib/order.js`: videos present in the admin's saved order appear in that order; videos ABSENT from the saved order (i.e. newly uploaded) go on top, sorted newest-first, ahead of the saved order.

**Why.** New uploads must be visible immediately without the admin re-dragging the list — invisible-until-curated uploads read as "upload failed."

**What breaks if violated.** Flip it to append-at-bottom and new uploads vanish below the fold or below the homepage cap (Decision 8); the admin thinks Bunny lost the file. Verify any change against `lib/__tests__/order.test.js`, which pins this behavior.

### 8. Homepage video count is a DISPLAY cap, not access control

**Decision.** `pages/api/videos.js` slices the default (unfiltered) list to `pvp:homepage_video_count` (default 2, as of 2026-07-10). Search (`?q=`) and collection filters look across the whole library. And any approved viewer can watch ANY video by GUID via `/watch/video/[id]` (`pages/watch/video/[id].js`) — its gate is approved-viewer-or-admin, nothing per-video.

**Why — stated plainly as intended behavior.** The cap is presentation (a tidy homepage), not a security boundary. Do not "harden" the watch page to only allow videos currently on the homepage — that is not the model, and it would break search results, resume-watching links, and share flows.

**Amended 2026-08-30 (Decision 13).** Access is no longer strictly binary: an approved viewer placed in a group sees only what their groups grant, and `/watch/video/[id]` enforces that. The rest of this decision stands unchanged — the homepage cap is still presentation, group gating is a separate axis from it, and a viewer in no group still sees the whole library. The original binary model is exactly what an ungrouped viewer still gets.

**What breaks if violated.** Treating the cap as access control creates a false sense of restriction (the GUIDs are enumerable via search anyway) and breaks legitimate deep links.

### 9. Rate limiter FAILS OPEN by design

**Decision.** `allow()` in `lib/ratelimit.js` wraps `limiter.limit()` in try/catch and **returns `true` on any error**. Sliding window: 60 requests / 10 s per `bucket:caller` (as of 2026-07-10). Applied to exactly three routes as of 2026-07-10: `pages/api/videos.js`, `pages/api/admin/upload.js`, `pages/api/admin/share.js`.

**Why.** Availability over strictness: the limiter's backend is the same Redis as everything else, and a Redis hiccup must never lock real users out of a portal whose whole job is playing videos. The limiter blunts abuse; it is not a security control.

**What breaks if violated.** Make it fail closed and the next Upstash blip takes the whole site down for everyone — the exact outage mode this design precludes.

### 10. Resilience-by-degradation: optional features must never break their host

**Decision.** Three features are explicitly best-effort:
- **Resume playback** (`components/ResumablePlayer.js`): `player.js` is dynamic-imported in try/catch; if the library fails to load, the constructor isn't found, or the progress fetch fails, the function returns early and **the video still plays** in a plain iframe. Progress saves at most every 8 s and its `fetch` swallows errors.
- **Audit logging** (`lib/audit.js`): `logAudit()` never throws — the write is try/catch-swallowed. The log is a capped Redis list (`lpush` + `ltrim` to 200 entries, as of 2026-07-10), so it cannot grow unbounded.
- **Push auto-announce** (`lib/push.js` `maybeAnnounceReady`, added v1.7.0): called from `GET /api/admin/videos` inside a try/catch — a push-send or Redis failure must never break the admin video listing. The whole push feature is also **inert unless both VAPID keys are set** (`pushEnabled()`), the same opt-in/inert posture as Sentry (Decision 12): no keys → button hidden, routes 503, no sends, nothing throws.

**Why.** Playback and admin actions are the product; resume-position and audit trails are conveniences. A broken convenience must degrade to absence, not take the core feature down with it.

**What breaks if violated.** Let `logAudit` throw and a Redis blip starts failing every admin action it decorates. Make ResumablePlayer's setup errors fatal and a CDN hiccup on player.js blanks the player. Preserve the swallow-and-degrade shape in any refactor.

### 11. Theme system: public GET, admin POST, hex-validated everywhere, pre-paint script

**Decision.** The two-color palette lives in Redis (`pvp:theme`). `GET /api/theme` is **public** (no session check — `pages/api/theme.js`) so the login page is themed for logged-out visitors; `POST /api/theme` is admin-only and rejects anything that isn't `#rrggbb` (`isValidHex` in `lib/theme.js`). Clients cache the palette in `localStorage` (`mvp_theme`), and an inline script in `pages/_document.js` re-applies it before first paint. That script is the app's ONLY `dangerouslySetInnerHTML`, it is a static string (no interpolation), and it re-validates both values against `/^#[0-9a-fA-F]{6}$/` before touching the DOM.

**Why.** Public GET: the login page renders pre-auth, so the palette endpoint can't require auth. Pre-paint script: without it, returning visitors flash default colors. Hex validation at BOTH the write (API) and the read (inline script): localStorage is attacker-influenceable on a shared machine and Redis contents shouldn't be blindly trusted by a script injected into every page — validation is what makes the static `dangerouslySetInnerHTML` safe.

**What breaks if violated.** Auth-gate the GET → unstyled login page. Interpolate anything dynamic into the `_document.js` script or drop its hex check → you've built an XSS gadget into every page load. Skip validation on POST → stored values flow to inline styles portal-wide.

**Amended 2026-09-03.** `GET /api/theme` now also returns the admin-set portal name (`pvp:site_name`), and `POST` accepts it — the endpoint is already public and already fetched once per page load, so the name needed no second round-trip. Three properties are load-bearing:

- **The name is NOT in the pre-paint script.** `localStorage.mvp_theme` stays colors-only, so the inline script's input is still nothing but two hex-validated strings. The name rides its own key (`mvp_site_name`) and is rendered through React, which escapes it. Putting an admin-supplied free-text string into that script would turn the app's only `dangerouslySetInnerHTML` into an XSS gadget on every page load — the exact thing this decision exists to prevent.
- **The name is cleaned on write** (`cleanSiteName` in `lib/branding.js`: control characters stripped, whitespace collapsed, clamped to 40 chars), and blank always resolves back to the default so the portal can never be left unnamed.
- **GET now fails soft.** The palette read is wrapped and `getSiteName()` swallows its own errors, so an Upstash blip yields default colors and the default name instead of a 500 on the public endpoint that renders the login page. It previously 500ed; that was pre-existing, and inconsistent with the degradation posture in Decision 10.

`lib/branding.js` is pure and client-safe; `lib/brandingStore.js` holds the Redis access and is server-only — the same split as `lib/theme.js` vs the API route, and for the same client-bundle reason as Decision 13's note about `lib/roles.js`.

### 12. Sentry is opt-in/inert; CI builds on dummy env vars

**Decision.** `withSentryConfig` wraps the build in `next.config.js`, but runtime reporting is inert until `SENTRY_DSN`/`NEXT_PUBLIC_SENTRY_DSN` are set (`instrumentation-client.js` for the browser; `sentry.server.config.js` / `sentry.edge.config.js`, loaded per runtime by `instrumentation.js`), and source-map upload only happens when `SENTRY_AUTH_TOKEN`/org/project exist. CI (`.github/workflows/ci.yml`) builds with a block of **dummy** env values (`AUTH0_*`, `BUNNY_*`, `ADMIN_EMAILS`, `KV_REST_API_*`).

**Why.** The Redis client (`lib/redis.js`) and Auth0 SDK construct at module load — a Next.js build imports API routes, so a build with missing env vars throws before it compiles anything. CI only needs values that are *present and well-formed*, not valid; real values live in Vercel. Sentry stays wired but silent so enabling it later is one env var, not a code change.

**What breaks if violated.** Delete the CI env block → every CI build fails at module load. Add a new module-load-time client without adding its dummy var to `ci.yml` → same. Hardcode a DSN → error telemetry from every fork/preview goes somewhere it shouldn't.

### 13. Roles are capability-gated; groups narrow access and are opt-in

**Decision (2026-08-30, v1.19.0).** Two related additions:

- **Roles.** Routes name a **capability** (`videos:manage`, `settings:manage`, `roles:manage`, …), never a role, and unknown names fail closed.
  - *v1.19.0–v1.27.0:* three fixed tiers — Admin, Manager, Viewer — in Redis sets `pvp:role_admins` / `pvp:role_managers`.
  - *Since v1.28.0 (amended 2026-09-25):* **custom roles**, as in the sibling repos. A role is a name plus a set of capabilities from the catalog in `lib/capabilities.js` (`pvp:roles`); a person holds any number (`pvp:user_roles`) and gets the union. Four properties are load-bearing, each tested: (1) capabilities are defined in code, never in Redis — unknown names are dropped on write and ignored on read; (2) `ADMIN_EMAILS` owners hold every capability without Redis being read, and cannot be assigned roles; (3) **no escalation** — `/api/admin/roles` refuses any create, edit, delete or assignment touching a capability the actor doesn't hold, on both sides of an edit or assignment, and giving a role to someone not yet approved also needs `viewers:manage` because a role approves; (4) resolution fails **closed** for non-owners. The route also refuses any change leaving nobody holding `roles:manage` — the successor to "never leave zero admins". The old sets become editable "Admin" / "Manager" roles through `lib/roleMigration.js` (idempotent, run from the Roles GET), and are read as a fallback until then so nobody is demoted between deploy and migration.
  - *Consequence:* `groups:manage` and `viewers:manage` are no longer always held together, so `/api/admin/groups` now needs `viewers:manage` as well to list or change a group's **members** (the split fv/fv2 make with `viewers.read`). `pages/admin.js` shows each tab and Access section only to someone whose capabilities open it, and asks for nothing it would be refused.
- **Groups.** A group is a named set of viewers plus grants (collection ids and video guids), stored in `pvp:groups` + `pvp:group_members:{id}` with a reverse index `pvp:user_groups:{email}`. `resolveAccess(email)` gates `pages/api/videos.js`, `pages/api/collections.js`, and `pages/watch/video/[id].js`.

**Why.**

- The env-var floor is the lockout-recovery path. If the stored roles are emptied, corrupted, or mis-edited, an `ADMIN_EMAILS` address still gets in, and it can be fixed from the Vercel dashboard without a deploy. Capability resolution also fails closed for everyone else on a Redis error — that can only ever *remove* a grant, never invent one, so it cannot escalate anybody. This is the "never risk admin lockout" non-negotiable, made concrete.
- **Groups are opt-in: a viewer in NO group is unrestricted and sees the whole library.** That is what makes this feature deployable at all — it changes nothing for anyone until an admin deliberately places someone in a group. Group gating also runs strictly *after* the approved-viewer check, so it can only narrow what an already-approved viewer sees.
- `resolveAccess` fails **open** (to `UNRESTRICTED`) on a Redis error, the same posture as `lib/ratelimit.js` and for the same availability reason: an Upstash blip must not blank the library for legitimately approved viewers.
- Share links are deliberately untouched by groups. `/watch/[shareId]` carries its own per-recipient token, so an admin can still share one video with someone whose groups wouldn't show it. Groups gate the library; shares gate one video each.

**What breaks if violated.**

- Make an `ADMIN_EMAILS` admin demotable "for consistency" → you have removed the only recovery path from a bad grant edit.
- Flip groups to default-deny (no group = see nothing) without first granting every existing viewer a group → the library blanks for every viewer at once on deploy, and it looks exactly like an outage.
- Make `resolveAccess` fail closed → an Upstash hiccup empties everyone's library.
- Call `isAdmin` from `lib/auth.js` in a route instead of going through `lib/roles.js` → that route silently ignores every Redis-granted admin. (It fails closed, so it's a denial rather than a bypass — but it's still drift, and drift is what Decision 2 exists to prevent.)
- Reference a `lib/roles.js` export from the *component* body of `pages/admin.js` → `lib/redis.js` and Node's `async_hooks` get pulled into the client bundle and the build fails. Keep those imports inside `getServerSideProps` and pass booleans through props.

**Amendment (2026-09-25, v1.29.0): staff limited to certain groups.** A person's roles may carry a group limit (`pvp:user_scope`, `lib/staffScopeRules.js` pure, `lib/staffScopeStore.js` storage, `lib/staffScope.js` route helpers). `getAccess` strips `settings:manage` / `roles:manage` / `audit:read` under a limit and records `contentScope` (what the limit's live groups grant, always restricted); `requireCapability` carries both. The invariants, each tested route by route in `lib/__tests__/scopedStaffRoutes.test.js` and each proved by sabotage:

- A limited caller never widens their own limit: no group create/delete/re-grant, no collection change, no homepage order. Their uploads are granted to their own groups — the one exception.
- The opt-in rule makes "no group" mean "everything", so a limited caller approves new people only INTO one of their groups, membership written before approval, and never removes anyone's last group.
- Removing a person or deleting a video needs every group involved inside the limit; removing a role holder is never a limited act.
- Only unlimited `roles:manage` holders set limits; owners are never limited; `holdersOf` does not count a limited holder for a portal-wide capability, so "someone can always manage roles" still holds.
- Resolution fails CLOSED: an unreadable limit gives no capabilities, and `resolveAccess(…, { staff: true })` gives nothing, never everything. (This is the one place `resolveAccess` fails closed: it concerns staff, whose recovery path is `ADMIN_EMAILS`.)
- Every file in `pages/api/admin/` either gates only on portal-wide capabilities or references `staffScope` / `staffScopeRules` — a static test fails CI otherwise.

*What breaks if violated:* read a missing limit row as "unlimited" after emptying it → a limited person whose groups were all deleted gets the whole portal; approve before writing the membership → a failure between the two leaves an approved viewer in no group, who sees everything.

### 14. email_verified enforcement is opt-in, staff-exempt, and fails open

**Decision (2026-08-31).** `email_verified` MAY now be enforced, but only through `lib/verification.js`, which is built so that the 2026-07-10 near-lockout cannot recur. Four guards, all mandatory:

1. **Off by default**, stored in Redis (`pvp:require_email_verified`), toggled from the admin Settings tab. Shipping the code changes nothing.
2. **Staff are always exempt** — owners and anyone holding a capability are never subject to it, whatever the toggle says. This is the recovery path: an admin can always reach `/admin` and switch it back off.
3. **Env bypass list** `EMAIL_VERIFIED_BYPASS_EMAILS`, mirroring `ADMIN_GEO_BYPASS_EMAILS`.
4. **Fails open** — any error reading the flag admits the caller.

Plus a fifth, non-negotiable property: **absence of the claim is not failure.** Only an explicit `email_verified === false` blocks; a token that doesn't carry the field admits the caller.

The app also **passively records** the observed claim per account (`pvp:email_verified_seen`) without enforcing anything, and the Settings panel reports how many observed viewers enabling it would block, by name. The API refuses to enable enforcement without `confirm: true`.

**Why the reversal.** Decision 2's "never checked anywhere" was a *constraint of the tenant*, not a principle: no mail server means the claim is `false` for everyone, so blanket enforcement is an outage. The maintainer asked for the capability on 2026-08-31. The resolution is that the dangerous part was never the check — it was enforcing an unsatisfiable claim, invisibly, with no exemption for the person who would have to undo it. All three of those are now structurally impossible.

**What breaks if violated.** Remove the staff exemption → the first admin to sign in after the toggle is locked out of the only UI that can turn it off, exactly reproducing the 2026-07-10 scenario. Treat an absent claim as `false` → every account on a token without the field is blocked. Make it fail closed → a Redis blip locks out the portal. Enforce it on `/watch/[shareId]` → every share link breaks the moment the toggle goes on (share recipients are the population *least* likely to be verified); shares are deliberately out of scope.

### 15. Scheduled publish/expiry is additive; access requests never grant

**Decision (2026-08-31).** Two smaller additions sharing one shape:

- **Schedules** (`lib/schedule.js`, `pvp:video_schedule`): optional `publishAt`/`expiresAt` per video. A video with **no entry** behaves exactly as before. Both bounds are independently optional; clearing both deletes the entry rather than storing nulls. Staff bypass so they can preview an unpublished video. Enforced in `pages/api/videos.js` and `pages/watch/video/[id].js`.
- **Access requests** (`lib/accessRequests.js`, `pvp:access_requests`): a signed-in but unapproved user can ask for access. The module **never writes to `pvp:approved_viewers`** — only `pages/api/admin/access-requests.js` does, behind `viewers:manage`.

**Why.** Both follow Decision 13's opt-in rule for the same reason: a default that hides content or narrows access on deploy is indistinguishable from an outage. And keeping the grant in the capability-gated route means there is exactly one place in the codebase that can widen the approved set.

**What breaks if violated.** Make an absent schedule mean "not published" → the entire library disappears on deploy. Let `lib/accessRequests.js` add the viewer directly → a self-serve endpoint reachable by anyone who can sign in becomes a self-approval endpoint.

**Addendum (2026-09-24) — repeating and per-group windows.** A schedule entry may also carry `repeat` (`{days, start, end, timeZone}`, weekly slots) and `groups` (`{<groupId>: {publishAt, expiresAt}}`).

- The repeat NARROWS the default window and is checked inside `scheduleState()`, so `isVisibleNow()` — and every enforcement point, the public page included — honours it with no new call site. It must stay there, and must not be applied to group windows: a group window is the documented way to preview outside the slot. A malformed stored rule reads as no rule (the same as an unusable date); `pages/api/admin/videos.js` refuses one with `validateRepeat` before it is stored.
- Group windows only ever ADD visibility: `isVisibleFor(entry, access.groupIds)` is the default window OR a window of one of the viewer's groups. Every viewer path passes `access.groupIds` from `resolveAccess` — `pages/api/videos.js` and the podcast feed through `filterScheduled(..., groupIds)`, and the watch page, `/api/transcript`, `/api/mylist`, `/api/rating` and feed artwork through `isVisibleFor`. Group grants (`canSeeVideo`) are still checked first, so a window never reaches a viewer the video's grants exclude.
- Why additive and why it must stay so: each of those call sites has to be handed the viewer's groups, and one will eventually be missed. Additive windows make that slip withhold an early preview; a window that could DELAY a video for a group would turn the same slip into showing it early. A window for a group that does not exist is refused when saved, and `DELETE /api/admin/groups` prunes the group's windows (`pruneGroupFromSchedules`, best-effort after the delete).
- Verify with: `npm test -- scheduleWindows scheduleRoutes ratingRoute transcriptRoute feedArtwork`.

### 16. Chapters and notes are additive metadata; access-request notices are best-effort

**Decision (2026-09-13).**

- **Per-video chapters and notes** live in `pvp:video_meta`, split across `lib/videoMeta.js` (pure — parsing, validation, formatting) and `lib/videoMetaStore.js` (Redis). A video with neither stores **no entry at all**; an entry that would be empty is deleted rather than written. Chapters render as clickable seek targets on the watch page, and notes are matched by the existing search **after** the group and schedule filters have already narrowed the list.
- **Per-video transcripts** live in **two** keys, `pvp:transcripts` (cues with timings, read one field at a time by `/api/transcript/[id]`) and `pvp:transcript_text` (the same words as one string, read by search), split across `lib/captions.js` (pure) and `lib/captionsStore.js` (Redis). Two keys rather than one because the access patterns differ: search needs one `hgetall` and **none of the timings**, and cue arrays run ~1,500 per 90-minute service — unlike chapters and notes, which are small and always read together, hence their single hash. Transcript matching joins title and note matching in `/api/videos` **after** the group and schedule filters, so it inherits the same guarantee. **Passage matching (2026-09-23)** is a fourth OR in the same filter: a query that IS a scripture reference (`parsePassageQuery`, `lib/scripture.js`, parsed once per search) also matches a title or notes citing an overlapping passage — over the same already-filtered list, so it inherits the guarantee too, and it only adds matches. `lib/scripture.js` is pure and client-bundled (the watch page lists passages), so it must not use regex lookbehind: a parse-time SyntaxError in Safari before 16.4. Verify: `npm test -- scripture videosRoute searchLink`; `grep -n "(?<" lib/scripture.js` prints nothing. **Word stems** are a fifth OR in the same filter (`lib/stem.js`, titles and notes, additive), skipped for a passage query — stems would widen "Philippians 2" to the whole book (`npm test -- stem videosRoute`). **Browse by book** is `GET /api/videos?index=books` — a MODE of that route, not a route of its own, so it passes through the one copy of the gate (approval, region, verified email) and is counted over `ordered`, after the group and schedule filters. A count is information ("Philippians (3)" says three videos exist); counting anything wider would leak what those filters hide. **Other languages** (2026-09-23) live in two MORE keys: `pvp:transcripts_alt` (`{guid}:{lang}` → cue array, every non-default track bunny produced) and `pvp:transcript_langs` (guid → `{default, all[]}`). The default track stays in `pvp:transcripts` and is the only one `pvp:transcript_text` indexes. `transcripts_alt` is a separate hash, not extra fields in `transcripts`, because the sibling repos read `transcripts` field names with `hkeys` and a `guid:lang` field there reads as a video that does not exist — this repo has no such read today, and keeping the layouts the same stops one being added later from quietly breaking. `clearTranscript` reads `transcript_langs` BEFORE deleting, since it is the only record of which `transcripts_alt` fields exist. Written only by `/api/admin/transcribe`, which spends money ($0.10/min of video at bunny) and therefore uses `allowCostly` rather than the shared 60-per-10s `allow`.
- **Per-viewer ratings** live in `pvp:ratings:{email}` (videoId → `'up'`/`'down'`), split across `lib/ratings.js` (pure) and `lib/ratingsStore.js` (Redis), with totals in a SEPARATE `pvp:rating_counts` hash (`{videoId}:up` → integer). The split is the privacy decision: the obvious shape is one hash per video with the email as the field, which reads better and makes the admin's totals a single `HGETALL` — and leaves a removed viewer's address in a row nothing cleans, because there is no sweep over video keys. Keying by viewer means removal is already the whole deletion story (weak point #3's sweep covers it), and the counters then hold integers and no identity at all. **Totals equal the votes (2026-09-23):** the vote and both counter moves are ONE Redis script (`VOTE_SCRIPT`, `lib/ratingScripts.js`), which reads the previous vote inside itself — before that they were two writes, and a failure between them or two racing clicks left a total wrong for good. `voteDelta()` is kept as the specification the script is tested against. `RECOUNT_SCRIPT` rebuilds and replaces `pvp:rating_counts` from every `pvp:ratings:*` hash in one atomic step; `/api/admin/maintenance` runs it **after** the per-viewer sweep, never beside it, because that sweep deletes whole ratings hashes and nothing else can take those votes out of the totals. Do NOT reintroduce a separate counter write. Rating is gated exactly like `/api/mylist`, verified-email check included. **Totals are staff-only** — a viewer sees their own vote and nothing else.
- **Per-viewer saved lists** live in `pvp:mylist:{email}` (videoId → epoch ms saved), split across `lib/mylist.js` (pure) and `lib/mylistStore.js` (Redis). Keyed by email exactly like `pvp:progress:{email}`, and deliberately a **separate key**: progress is written on a timer from playback, this only by an explicit click, so merging them would let one race the other. Saving is gated by every check `pages/watch/video/[id].js` performs — including **`isVerified`** — because a successful write is itself an answer to "does this id exist?". Capped at 200 by `lib/mylist.js`, refused at the cap rather than dropping the oldest. **This is a per-viewer key family, so it is swept by `lib/maintenance.js` alongside progress** (see below).
- **AI chapter suggestions are never a write** (2026-09-19). bunny's Transcribe AI can generate chapters; `generateChapters` is opt-in on `transcribeVideo` and everything else it can generate stays off. What it produces lands on **bunny's** video object, never in `pvp:video_meta`. `lib/aiChapters.js` reads it back — pure, importing only `lib/videoMeta.js` — and the `suggestions` branch of `/api/admin/transcribe` writes nothing at all: not the meta entry, not the transcript, not the audit log, since nothing changed. The proposal lands in the admin's textarea and becomes a chapter list only when they save, through the same `parseChapters` path a typed list takes. The branch sits **before** `allowCostly`, so a free read cannot reach the paid call and is not refused when the paid budget is spent.
- **Access-request notifications** (`lib/accessRequestNotify.js`) tell holders of `viewers:manage` — owners and anyone whose roles give it, exactly the people who can approve — when a request arrives. They fire **only when `submitRequest` reports the request is new**, never on a re-ask.

**Why.**

- The pure/store split is the same one Decision 14's `lib/branding.js` uses, for the same reason: `pages/admin.js` parses chapter text in the browser to show the admin what was understood, and importing `lib/redis.js` into a component pulls Node's `async_hooks` into the client bundle and fails the build.
- Additive-by-default follows Decisions 13 and 15. Chapters and notes are decoration on top of playback, so both stores **fail soft** (`listVideoMeta` returns `{}`, `getVideoMeta` returns `null`) — an Upstash blip must not fail a watch page.
- The parser **reports the lines it could not read** rather than dropping them silently. A chapter list that is quietly short is a support call. The suggestion reader follows the same rule, and for the same reason it reads bunny's field names liberally: `title`/`start` come from bunny's docs and this path has never run against a live job, so a docs/reality mismatch must surface as "3 suggestions could not be read", never as an empty list with no explanation.
- **The AI proposes; a person accepts.** Two writers for one field is how hand-written work gets silently replaced — the admin who typed `24:15 Sermon` would have no way to notice a transcription job had overwritten it, and no way to get it back. Keeping acceptance in the admin's hands costs one click and removes the whole class of failure. Anything future that generates content overlapping what a person authors here goes somewhere the person's copy is not.
- `ResumablePlayer` exposes its seek function through an `onSeekAvailable` callback rather than the watch page reaching into the player. When player.js fails to load the callback never fires, and chapters render as plain text instead of dead buttons — the resilience rule in Decision 10 applied to a new surface.
- Notifications are swallowed end-to-end and inert without `RESEND_API_KEY` / VAPID keys. A viewer's "please let me in" must never fail because a notification did.

**What breaks if violated.**

- Make an absent `pvp:video_meta` entry mean anything other than "no chapters, no notes" → every video grows phantom metadata.
- Let the transcription path write chapters directly → a hand-typed list is replaced by a job the admin ran for the captions, silently and unrecoverably.
- Let the notification throw out of `pages/api/access-request.js` → a mail outage turns the access-request form into an error page for the exact people who cannot get in any other way.
- Notify on every submission instead of only new ones → a viewer refreshing the not-approved page floods every admin's inbox.
- Search notes **before** applying the group/schedule filters → search becomes a way to discover videos a viewer is not allowed to see.

### 17. Public videos are opt-in and fail CLOSED; the podcast feed is token-bound

**Decision (2026-09-13).** Two features that, uniquely in this codebase, WIDEN access. Both are deliberately narrow.

**Public videos.** An admin can mark one video viewable without a login. `pvp:public_videos` holds the guids; `lib/publicWatch.js` holds the whole access decision; `pages/watch/public/[id].js` is a thin renderer over it.

- **A separate route, never a relaxed existing one.** The alternative — an "or public" branch in `pages/watch/video/[id].js` — would make every future edit to the invite-only gate re-reason about the anonymous case. There is now exactly one file to audit for "what can a stranger see?", and the answer is one video.
- **`isPublicVideo` fails CLOSED** on a Redis error. This is the ONLY module here that does; the rate limiter, groups, schedules, chapters and verification all fail open because failing closed would lock out legitimate viewers. Here the asymmetry reverses: a briefly-unavailable public link is categorically better than publishing the library during an Upstash blip. Do not "make this consistent".
- **Uniform refusal.** Private, missing, and out-of-window all return the same message, so probing cannot distinguish them.
- It is gated on **`settings:manage` (admin-only)**, not `videos:manage`, and lives on its own route `pages/api/admin/public-videos.js`. Publishing to the open internet is a different kind of decision from curating the library.
- It still honours the **publish/expiry window** and the viewer geo whitelist, and still uses a **signed, time-limited embed token**. Public means no login; it never means an unsigned or permanent URL. No watermark, no progress, no per-viewer keys — there is no email.

**Podcast feed.** Podcast apps cannot sign in, so each viewer gets a private feed URL carrying a 256-bit token (`lib/feedTokens.js`).

- The token is **only an identity claim**. `pages/api/feed/[token].js` re-applies the approved-viewer check, group narrowing and schedule filtering **on every fetch against live data**, so removing a viewer kills their feed on the next poll with no separate revocation.
- Tokens are **rotatable** by the viewer and revoked when a viewer is removed. `resolveToken` fails closed.
- **Episode artwork (2026-09-23)** is `pages/api/feed/[token]/[file].js` — a second session-less route. Each item's `<itunes:image>` points at `/api/feed/<token>/<videoId>.jpg` on this app, NOT at a signed CDN URL: apps cache art keyed on the URL, and a signed one changes on every refresh. That route re-makes the feed's checks per fetch (token, approved-or-staff, video exists, groups, publish window read FAILING CLOSED for non-staff), gives one bare 404 for every refusal, validates bunny's thumbnail file name, and only then 302s to a 15-minute signed URL via the unchanged `getThumbnailUrl` (`npm test -- feedArtwork podcastFeed`).
- `lib/bunny.js` gained `getVideoFileUrl` — a NEW consumer of the SAME CDN URL-token formula `getThumbnailUrl` uses. **The three signing formulas are untouched**; the change to that file is purely additive (zero lines removed).

**What breaks if violated.**

- Make `isPublicVideo` fail open → an Upstash blip publishes every video to anyone who guesses a guid.
- Read a missing public flag as "public" → access widens by omission, which is how this kind of feature leaks.
- Trust the feed token without re-checking the approved set → a removed viewer keeps a working feed forever.
- Let the public route reuse the invite-only page → two access models in one file, and the next person to edit it has to hold both in their head.

**Known unverified dependency.** Feed enclosures point at Bunny CDN media URLs, and **Bunny's hotlink protection is referrer-based** — a signed URL with no `Referer` 403s by design (`bunny-reference` §5), which is exactly what a podcast app sends. Two things must hold at the Bunny end and **neither could be checked from the codebase**: the rendition named by `PODCAST_MEDIA_FILE` must exist, and the pull zone must accept token-authenticated requests without a referrer. Until both are confirmed against the live library, treat feed playback as unproven.

---

### 18. A scheduled-job route has no session; CRON_SECRET is its whole gate, and it is inert without one

**Decision (2026-09-24).** Finished transcriptions used to be collected only when an admin opened the Videos tab. `pages/api/cron/transcripts.js` now runs the same collector on a schedule (`vercel.json` `crons`, daily).

- **The caller is Vercel's cron runner, not a person.** There is no session and no middleware in this repo, so nothing upstream guards the route. `lib/cronAuth.js` is the gate: no `CRON_SECRET`, a blank one, or one under 16 characters → **404**, as if the route did not exist; anything but `Authorization: Bearer <CRON_SECRET>` → **401**, compared in constant time over digests; GET only. The secret is trimmed, because HTTP strips whitespace from the header Vercel sends.
- **Safe to repeat.** Vercel may deliver a run twice, and an admin page load may overlap one. A lock (`pvp:transcribe_collecting`, SET NX EX 300, released by a compare-and-delete script so a run that outlived its lock never frees a newer holder's) makes the second skip, and a collected video is no longer pending.
- **Counts only** in the response; each collected video is audited as `scheduled job`. A run checks up to 25 videos (an admin page load, 3).
- **Daily, and the pending limit is three days.** Vercel's Hobby plan refuses to deploy a cron more frequent than daily and may run it up to 59 minutes late; with the old 24-hour limit a job queued just after one run could be dropped before the next. On Pro the schedule can be every 15 minutes.

**What breaks if violated.** Skip the secret → anyone can trigger bunny calls and audit writes. Run when no secret is configured → the job is open on every deployment that has not set one. Put a middleware in front of it without excluding `/api/cron/` → the runner is refused (no session, possibly no country) and collection silently stops. Drop the lock → overlapping runs fetch and audit the same video twice.

### 19. Comments are gated like watching; the author's email never reaches another viewer

**Decision (2026-09-24, the owner's choices).** Anyone who can watch a video can read and add comments; a comment is live at once; its author, or anyone holding `comments:manage`, can delete it; other viewers see the author's account name.

- **The same gate as the watch page**, in the same order (`pages/api/comments.js`): approved or staff, region, verified email, the video exists (`getVideoById`), group grants (`canSeeVideo`), and — for reading and writing, staff exempt — the publish window (`isVisibleFor` with the viewer's groups). Every refusal after sign-in is the same 404. Deleting your own comment skips only the window.
- **Identity is the session.** No request field names a person; the stored email decides "mine". `commentView` (`lib/comments.js`) sends other viewers a display name only — an email-shaped profile name is cut to its local part — and adds the email only for `viewers:manage` holders.
- **Moderation** by `comments:manage` is audited as `comment.delete`. Writes go through a dedicated limiter, 30 an hour (`allowWriting`), not the 60-per-10-seconds flood guard. Text is refused past 1,000 characters and stripped of control, zero-width and bidi-override characters. At most 500 per video, enforced by a Lua script; removed with the video.

**What breaks if violated.** Skip the scope or window check → the route becomes a way to talk about, and probe for, videos a viewer cannot see. Show the email → the approved viewer list is published to every viewer, one comment at a time. Use the flood guard → one person can bury a sermon under sixty comments in ten seconds.

---

### 20. "The library" means every page; one video is looked up directly

**Decision (2026-09-24).** Every list that means the library reads it through `listAllVideos()` (`lib/videoLibrary.js`); every page or route about ONE video looks it up with `findVideo()`. Neither ever asks bunny for page 1 and stops.

- **Lists** — `/api/videos` (homepage, search, collection filter, Browse by book), `/api/admin/videos`, `/api/admin/analytics` and `/api/feed/[token]`. `listAllVideos` reads page 1, then the rest in parallel, counting pages in the size bunny actually served, de-duplicated by guid, up to 10 pages; past that it returns `truncated: true`, which the Videos tab (`X-Library-Truncated` header), Analytics and a search say out loud. A failed page throws rather than answer short. Filters and the custom order apply BEFORE any cut (the feed keeps 100 episodes, chosen after the filters). `/api/admin/order` accepts at most the same 1,000 ids.
- **One video** — the watch page, `/api/rating`, `/api/mylist`, `/api/transcript/[id]` and `lib/publicWatch.js` call `findVideo(id)`: null for a malformed id (bunny is never asked) or an unknown one → 404; a THROW when bunny could not be asked → 502, as before. `getVideoById` keeps its own inline GUID check (invariants — CodeQL needs it inline).

**What breaks if violated.** Read page 1 alone → everything past the newest 100 disappears without a word: search cannot find it, a group granted an older collection sees an empty homepage and feed, the admin cannot manage it, and its own link says "Video not found." That was this portal until 2026-09-24.

---

## B. Invariants checklist

Walk this list on every review that touches auth, API routes, Redis, or `lib/bunny.js`. Every line must hold:

- [ ] Every route in `pages/api/admin/*` calls `requireCapability` and 403s otherwise (18 routes, as of 2026-08-30). `lib/roles.js` is the only place that decides what a caller may do; `lib/auth.js`'s `isAdmin` is its `ADMIN_EMAILS` floor primitive and is called from nowhere else.
- [ ] `ADMIN_EMAILS` is still an always-wins floor: `resolveCapabilities` returns the whole catalog for an owner before reading Redis, and `/api/admin/roles` refuses to assign roles to one. It still refuses any change leaving nobody holding `roles:manage`, and still refuses escalation on every write (lib/__tests__/rolesRoute.test.js).
- [ ] A new capability is added to `lib/capabilities.js` (catalog + label) AND enforced by a route in the same change — `capabilities.test.js` fails on a capability no route names.
- [ ] Group gating still runs AFTER the approved-viewer check, and a viewer in no group still resolves to `UNRESTRICTED` (Decision 13 — flipping this to default-deny blanks the library for every viewer at once).
- [ ] `pages/admin.js` imports from `lib/roles.js` ONLY inside `getServerSideProps` (it reaches `lib/redis.js` → `async_hooks`; referencing an export in the component body pulls that into the client bundle and fails the build). `lib/capabilities.js` is the pure half and is safe anywhere; keep Redis out of it.
- [ ] `pages/admin.js` still has its `getServerSideProps` gate (redirect non-session → login, non-staff → `/`).
- [ ] Every Redis key goes through `k()` (`lib/redis.js`); no raw string keys anywhere, including limiter prefixes.
- [ ] No `app/` directory; no `middleware.js`; `proxy.js` does nothing but `return auth0.middleware(request)` and its matcher skips `api/cron/` (Decision 1, amended 2026-09-24 — a security posture, not a style choice). Every page and API route still reads the session (`getSession` from `lib/auth0.js`) and decides access itself.
- [ ] The three signing formulas in `lib/bunny.js` are byte-exact per Decision 4; TUS expiry in Unix **seconds**; the TUS and thumbnail-CDN signers `.trim()` their env inputs (the embed-view-token signer `signVideoToken` does NOT trim — not a bug, don't "fix" it).
- [ ] `getEmbedUrl` output ends with `autoplay=false`.
- [ ] `GET /api/theme` is public; `POST /api/theme` is admin-only; all color values hex-validated on write AND in the `_document.js` pre-paint script.
- [ ] GUID validation (`GUID_RE.test(...)`) stays **INLINE** inside each mutating function in `lib/bunny.js` (`updateVideoTitle`, `deleteVideo`, `deleteCollection`, `setVideoCollection`). CodeQL's dataflow analysis only recognizes it as an SSRF sanitizer when inline — extracting it to a shared helper re-opens the findings (commit `eb4bcdd`).
- [ ] The share-mismatch error in `pages/watch/[shareId].js` never reveals the intended recipient's email — it says the link "isn't valid for your account," nothing more.
- [ ] `email_verified` is enforced ONLY via `lib/verification.js` (Decision 14): off by default, staff unconditionally exempt, env bypass honoured, fails open, and an absent claim admits. Never gate `/watch/[shareId]` on it.
- [ ] An unscheduled video and an ungrouped viewer both behave exactly as they did before those features existed (Decisions 13 and 15).
- [ ] A video with no `pvp:video_meta` entry behaves exactly as before chapters/notes existed, and note-matching in search runs only over the already-filtered list (Decision 16).
- [ ] Deleting a collection clears it from every group scope that granted it (`pruneCollectionFromGroups`), and never throws into the delete path.
- [ ] Deleting a video clears it from every group that granted it (`pruneVideosFromGroups`, 2026-09-23) — cancelling an upload deletes its half-made video, which an upload may already have ticked into groups. `/api/admin/upload` grants groups only for a caller holding `groups:manage` (checked even though every uploading role holds it today), refuses unknown groups BEFORE `createVideo`, and never fails the upload for a grant that fails after it (`npm test -- uploadRoute uploadGrants groupGrants videoDeleteRoute`). There is no stored default group, by design. A grant naming a collection that no longer exists is clutter at best and a grant a reused id inherits at worst — the same no-orphans rule the per-viewer keys follow.
- [ ] Only approved viewers can be added to a group: `planGroupAdditions` refuses an address outside `pvp:approved_viewers` and REPORTS it, and a failure to read that set means "could not check" rather than "refuse everybody" (`lib/__tests__/groupMembership.test.js`).
- [ ] `groups:manage` and `viewers:manage` still hold the SAME roles in `lib/roles.js`. The sibling repos gate group membership on a viewer-read capability as well, because their roles are delegated per capability; here the two are granted together, so that split would be ceremony. If they ever diverge, `/api/admin/groups` needs that check — the membership list and the per-address "not an approved viewer" answer are both the viewer list. A test fails when they diverge.
- [ ] `pvp:transcribe_pending` is keyed by VIDEO, not viewer, and so is correctly absent from `VIEWER_KEY_PREFIXES`. It cannot accumulate orphans: every marker is cleared on ingest or by its own three-day deadline (`lib/transcribeQueue.js`); the admin video list and the scheduled job (Decision 18) do the collecting.
- [ ] `pages/api/cron/*` answer 404 without a `CRON_SECRET` of 16+ characters and 401 without the matching bearer — nothing else guards them in this repo (no middleware), and `cronTranscriptsRoute.test.js` fails if a middleware is ever added that does not skip them.
- [ ] Every per-viewer key family is deleted by `lib/viewerData.js` on removal AND listed in `lib/maintenance.js`'s `VIEWER_KEY_PREFIXES` (progress, mylist, ratings). A family added without that line recreates weak point #3 and nothing will ever collect it (Decision 16; `lib/__tests__/ratings.test.js` pins the list).
- [ ] `pvp:rating_counts` holds integers and no email, `/api/rating` returns no totals to a viewer, a vote reaches storage as ONE `recordRating` call (one Redis script, vote and counters together), and `/api/admin/maintenance` recounts only after the per-viewer sweep (Decision 16; `npm test -- ratingRoute ratingScripts ratingsStore.redis maintenanceRoute` — the two `redis` suites need `redis-server`: skipped locally without it, FAILING under CI without it).
- [ ] Nothing on the transcription path writes chapters: `lib/aiChapters.js` imports only `lib/videoMeta.js`, and the `suggestions` branch of `/api/admin/transcribe` calls no store, no audit and no paid API, and is handled before `allowCostly` (Decision 16; `lib/__tests__/aiChapters.test.js` pins all four).
- [ ] A request for a transcript language the video does not have is answered with the default track AND `missing: true`, never silently; the collector stores nothing until the default track parses, and one unreadable translation costs only itself (`lib/__tests__/transcriptRoute.test.js`, `lib/__tests__/transcriptCollect.test.js`).
- [ ] A video with no `pvp:transcripts` entry shows no transcript panel and no error, and `/api/transcript/[id]` performs EVERY check `pages/watch/video/[id].js` performs — approval, region, **`isVerified`**, group grants and publish window. A transcript is the whole content of a private video in text form, so a laxer gate there is a way to read a video you cannot watch.
- [ ] `notifyNewAccessRequest` still cannot throw into the request path, and still fires only when the request is new.
- [ ] `isPublicVideo` still fails CLOSED, the public route still refuses uniformly, and nothing outside `lib/publicWatch.js` decides anonymous access (Decision 17).
- [ ] `pages/api/feed/[token].js` still re-checks the approved set, groups and schedules on every fetch — the token alone grants nothing.
- [ ] `pages/api/feed/[token]/[file].js` (episode artwork) makes the same checks, fails closed on an unreadable schedule, and signs nothing for a request it refuses.
- [ ] `POST /api/progress` accepts only a bunny video id, a finite position and a bounded title, and writes through `saveProgress` (`lib/progressStore.js`), which keeps each `pvp:progress:{email}` hash at `MAX_PROGRESS_ENTRIES` (1,000). Deleting a video clears its schedule (`clearSchedule`) and watermark override (`setVideoWatermarkMode(id, 'default')`) with its other per-video rows (`npm test -- progress progressRoute progressStore.redis videoDeleteRoute`).
- [ ] Nothing that means "the library" reads bunny's page 1 alone, and nothing looks one video up in a list: lists go through `listAllVideos()`, single videos through `findVideo()` (Decision 20; `npm test -- videoLibrary bunnyPaging wholeLibraryRoutes`).
- [ ] `lib/bunny.js`'s three signing formulas remain byte-identical; `getVideoFileUrl` is additive and reuses the CDN-token formula unchanged.
- [ ] `lib/accessRequests.js` never writes `pvp:approved_viewers`; only `pages/api/admin/access-requests.js` does, behind `viewers:manage`.
- [ ] Every admin route authorizes BEFORE checking `req.method`, so an unauthorized caller gets 403 rather than 405 (`lib/__tests__/apiGates.test.js` pins this).
- [ ] `allow()` in `lib/ratelimit.js` fails open; `logAudit()` in `lib/audit.js` never throws; `ResumablePlayer` failures never block playback.
- [ ] `BUNNY_API_KEY` never appears in any response payload or client bundle; browsers only ever receive TUS signatures.
- [ ] The admin-set app icon (2026-09-24) is the one admin-uploaded file served from this origin to anyone, pre-login (`/api/app-icon/<size>`). `lib/appIcon.js` accepts only a PNG — by signature and IHDR header, never a declared type — of EXACTLY the size it is filed under, under a byte cap, and it is served as `image/png` with `nosniff` and `default-src 'none'`. Never widen it to SVG ("it is only an icon" is how a script ends up running on the site's origin). In `pvp:app_icon` the version is written LAST, cleared FIRST, and letter-prefixed because Upstash JSON-parses all-digit strings (`npm test -- appIcon appIconRoutes manifest podcastFeed`).

## C. Known-weak points

Stated plainly. These are accepted risks with named mitigations, not secrets. Do not "discover" them as new findings; do not fix them as drive-bys inside unrelated changes (see `change-control`). Remediation is tracked in `security-currency-campaign`.

| # | Weakness | Current mitigation | Hardening candidate |
|---|---|---|---|
| 1 | Email trust is unverifiable — `email_verified` can never be enforced (no Auth0 mail server), so identity = "controls an Auth0 login whose email string matches" | Auth0 tenant sign-ups disabled; invite-only viewer set | Add a mail provider to Auth0, then (and only then) revisit verification |
| 2 | `/api/progress` writes to Redis on every playback tick (~8 s per active viewer) (`pages/api/progress.js`) | **Closed 2026-09-24.** Rate-limited by the shared `allow(callerId(...))` flood guard (this row was stale: the guard was already there), and now bounded too: only a bunny video id (`isVideoId`), a title of at most 200 characters, and at most 1,000 videos per viewer (`lib/progressStore.js` — one Lua script on the common path, least-recently-watched eviction at the cap) | — |
| 3 | `pvp:viewer_last_seen` and per-user `pvp:progress:{email}` hashes grow unbounded — no TTL, no pruning | **Removal now deletes a viewer's data (2026-10-11, owner decision):** `DELETE /api/admin/viewers` calls `forgetViewerData` (`lib/viewerData.js`) BEFORE removing access — `FORGET_VOTES_SCRIPT` takes their votes back out of the totals and deletes the hash in one script, progress and saved list are deleted, and `deleteCommentsBy` walks the per-video comment hashes by SCAN; a failure answers 502 and leaves them listed so removing them again retries it; staff (`listStaffEmails`, which throws rather than guess) keep their data. Also partly mitigated: `sweepOrphanedViewerData` in `lib/maintenance.js` clears orphaned per-viewer hashes for EVERY family listed in its `VIEWER_KEY_PREFIXES` (progress, mylist and ratings today — `lib/__tests__/ratings.test.js` asserts all three are listed) — adding a per-viewer key without adding it there is how this weak point was created, and viewer removal now also clears group memberships (`removeUserFromAllGroups`). `viewer_last_seen` is still unbounded | TTLs on `viewer_last_seen` |
| 4 | Redis backup is manual — an owner downloads it in Tools → Backup (`lib/features/backup.js`, 2027-01-01); a weekly encrypted one is made once storage, `BACKUP_KEY` and `CRON_SECRET` are set (2027-01-02) | Off until configured | Copy one outside the bunny account |
| 5 | Vercel deploys `main` independently of CI (`vercel.json` enables git deploys; `ci.yml` has no deploy gate) — a broken push CAN reach production; **CI is an alarm, not a gate** (as of 2026-07-10) | CI failure notification prompts a fix/revert | Vercel "require CI checks" or deploy-hook gating |
| 6 | Thumbnails silently degrade when `BUNNY_CDN_HOSTNAME` is unset — `getThumbnailUrl` returns `''` and the homepage falls back to a list layout; looks like a UI bug, is actually config | Documented fallback; UI handles empty thumbnails | Startup/env-check warning surfacing the missing var |

## lib/features: what must stay true (2027-01-01)

Series, notes, clips, required viewing, live events, the weekly email, spoken passages, transcript
corrections, comment reports, exports and backup live in `lib/features` and `components/features`,
**the same files in all three portals**. Everything specific to this one is in `lib/portal.js`. Change a
shared file in one portal and the others need the same change; do not import this portal's own modules
into it (`lib/scripture.js`, `lib/comments.js` and `lib/redis.js` are the exceptions — all three have them).

- **Access has one answer.** Viewer routes call `requireViewerCtx`, then `visibleVideo` / `visibleVideos`, which apply
  the portal's own approval, region, group and publish-window rules. A video out of reach and one that does not exist
  are both the same 404.
- **Staff routes call `requireStaffCtx` first.** Portal-wide ones pass `unscoped: true`; the rest ask
  `videoAllowed(video)`. Backup is owners only. `admin/tools` opens to any capability it lists and returns only the
  sections that person may use.
- **`/api/unsubscribe` has no session, on purpose.** Its HMAC token names one address, and the one thing it can do is
  turn that address's email off. POST only, so a link scanner cannot trigger it. `proxy.js`'s matcher leaves it out.
- **The weekly email** is sent by `/api/cron/daily`, which is gated by `CRON_SECRET` like the other job. An address is claimed before its email is sent
  and released on failure: never two in a week. Access is decided at sending time.
- **A live address reaches only the people the event is for**, and only once it opens. It is framed only if
  `embedAddress` recognises the service.
- **Watch coverage is client-reported.** Nothing may be unlocked by it.
- **A backup never contains** push subscriptions, podcast tokens or transcripts (`LEFT_OUT` in `backup.js`). A new key
  that is a credential must be added there.
- **New keys here go into `cleanup.js`**, which the per-video and per-viewer clean-up call.

| Route | Guard |
|---|---|
| `series`, `my-notes`, `watched`, `required`, `live`, `digest`, `search-moments`, `comment-report` | `requireViewerCtx` |
| `admin/series`, `admin/live` | `videos:manage`, unscoped |
| `admin/required` | `groups:manage`, unscoped |
| `admin/export` | the capability of each file, unscoped |
| `admin/transcript` · `admin/dropoff` · `admin/comments` | `videos:manage` · `analytics:read` · `comments:manage`, per video under a group limit |
| `admin/tools` | any of the above |
| `admin/backup` | owner |
| `unsubscribe` | signed token |

| Key (after `pvp:`) | Type | Shape | Written by | Limit |
|---|---|---|---|---|
| `watched:{email}` | HASH | video id → bitmask of the 20 parts played | `PLAY_SCRIPT` (`watchedStore.js`) via `/api/watched` | deleted with the viewer |
| `retention:{video}` | HASH | part 0–19 → how many viewers played it; no identity | the same script, staff left out | deleted with the video |
| `mynotes:{email}` | HASH | video id → that person's notes | `myNotes.js` via `/api/my-notes`; read only for its owner | deleted with the viewer |
| `series` | HASH | id → `{title, description, videoIds}` | `seriesStore.js` | 200 series |
| `assignments` | HASH | id → `{title, note, groupIds, videoIds, due}` | `assignments.js` | 100 |
| `live` | HASH | id → event, including the embed address | `liveStore.js` | 100 |
| `commentreports` | HASH | `{video}:{comment}` → `{by: [keyed hashes], at}`; never an address | `commentReports.js` | cleared with the comment or video |
| `transcript_fixes` | HASH | `{video}[:{lang}]` → `[{start, from, to}]` | `transcriptFixes.js`, reapplied by the captions store on every write | 2,000 per transcript; deleted with the video |
| `spokenrefs` | HASH | video id → passages said; derived, rebuilt when missing | `spokenStore.js` | dropped when the transcript changes |
| `digest_optin` | HASH | email → when they turned the weekly email on | `digestStore.js` | deleted with the viewer |
| `digest_sent:{Monday}` | SET | addresses claimed for that week's email | `digestStore.js` | 21 days |

Comments (`comments:{video}`) also gained `parentId`, always a top-level comment.

**Added 2027-01-02** (handouts, tags, courses, group pages, live chat and reminders, weekly backups, AI, listening,
downloads, languages, big screen):

- **Direct media addresses have two more callers.** `/api/media` gives a signed-in viewer a signed file address good for
  up to four hours, for listening or saving, and `/api/cron/audio` gives the conversion job one. The first is off until staff
  turn it on and checks `visibleVideo` every time; the second answers only to `CRON_SECRET`. The normal player still
  never sees one.
- **Storage is private.** `BUNNY_STORAGE_KEY` stays on the server, and handouts and backups are streamed through routes
  that have checked the caller. Only audio is served by a pull zone, and `listening.js` refuses to without a token key,
  because that zone also holds the handouts.
- **Group pages and chat carry names, never addresses.** Membership is asked every time. Staff are not let in by being
  staff: whoever appoints leaders can appoint themselves, and that is logged.
- **Quiz answers never leave the server**, and a certificate may unlock nothing.
- **The AI sees only what the asker may watch**, and only as material. Passage numbers it was not offered are dropped; an
  answer resting on none is not shown. `takeFromToday` is the one limit here that fails closed: it bounds the bill.
- **`public/sw-offline.js` keeps one page, `/downloads`**, and its scripts. That page has no `getServerSideProps` and must
  hold nothing about the person. Nothing else may be added to that cache.
- **Text is translated by its English wording** (`components/features/Translate.js`). What people wrote must sit inside
  `translate="no"` or one of the classes listed there. Changing an English phrase loses its translation: change the key
  in all four files of `lib/features/languages`.
- **`/api/cron/daily`** replaces `/api/cron/digest`; one job, because the host's free plan limits how many there are.

| Route | Guard |
|---|---|
| `watch-extras`, `handouts`, `browse`, `course`, `groups`, `live-chat`, `language`, `ask`, `media`, `nav` | `requireViewerCtx` |
| `admin/tags`, `admin/courses`, `admin/listening` | `videos:manage`, unscoped |
| `admin/handouts`, `admin/handout-part` · `admin/summary` | `videos:manage`, per video under a group limit (a series needs none) |
| `admin/groupspaces` | `groups:manage` and `viewers:manage`, unscoped |
| `admin/backup-store` | owner |
| `cron/daily`, `cron/audio` | `CRON_SECRET` |
| `assetlinks` | none: public by design, 404 until configured |

| Key (after `pvp:`) | Type | Shape | Written by | Limit |
|---|---|---|---|---|
| `video_tags` | HASH | video id → `{speakers, topics}` | `tags.js` | 10 of each; deleted with the video |
| `speakers` | HASH | name in lower case → `{name, bio}` | `tags.js` |  |
| `handouts` | HASH | `v:{video}` or `s:{series}` → list of files, links, questions | `handouts.js`; files in storage under `handouts/` | 20 each; deleted with the video or series |
| `courses` | HASH | series id → `{passMark, quizzes}`, **including the right answers** | `courses.js` | deleted with the series |
| `course_results:{email}` | HASH | `{series}:{video}` → score | `courses.js` | deleted with the viewer |
| `certificates` | HASH | id → `{email, name, seriesId, title, at}` | `courses.js` | deleted with the viewer |
| `groupspaces` | HASH | group id → `{leaders, note, noteAt}` | `groupSpaces.js` | deleted with the group |
| `groupposts:{group}` | HASH | post id → post, with its author's address (never sent out) | `groupSpaces.js` | 500; deleted with the group |
| `display_names` | HASH | email → the name they go by on group pages | `groupSpaces.js` | deleted with the viewer |
| `live_remind:{event}`, `live_reminded:{event}` | SET | addresses that asked; that were told | `liveExtras.js` | about 30 days after the event |
| `livechat:{event}` | LIST | messages | `liveExtras.js` | 500; 30 days |
| `languages` | HASH | email → language chosen | `languageStore.js` | deleted with the viewer |
| `listening` | STRING | `{listen, downloads}` | `listening.js` |  |
| `audio` | HASH | video id → `{bytes, at}` of its MP3 | `listening.js` via `/api/cron/audio` | deleted with the video |
| `summaries` | HASH | video id → saved summary | `summaries.js` | deleted with the video |
| `ai_use:{day}` | STRING | AI uses that day | `ai.js` | 2 days |

**Added later on 2027-01-02** (playlists, suggestions, reading plans, translations, watch together, sign-up, questions
and polls, new videos, recordings, linked portals):

- **`/api/peer` is the one route that acts for an owner without a session.** `peers.js` `opened()` must refuse unless the
  request is signed with `PEER_SECRET`, made for this address, under five minutes old and never seen before (Redis down
  means no), and `perform()` must then find that the named person is an owner **here**. Every refusal to open is a 404. It removes only
  plain viewers, and never changes roles.
- **Removing a viewer goes through `lib/viewerRemoval.js`** from every place that does it, so nothing is left behind.
- **A shared playlist is filtered for whoever opens it**, and a room says nothing of a video the member may not watch.
- **The recording of an event limited to groups is published to those groups** (`limitRecording`) before it can be listed.
- **Nothing the AI drafts is published until staff save it**, and a failed piece of a translation is not kept.
- **Imports run one at a time** (`oneAtATime`) and find their video by an id in its title: bunny does not say which it made.
- **A place at an event is worked out from the order of sign-up**, never stored, so two people cannot take the last one.

| Route | Guard |
|---|---|
| `playlists`, `picks`, `plans`, `together`, `live-ask`, `checkin` | `requireViewerCtx` |
| `admin/plans`, `admin/prepare`, `admin/recordings` | `videos:manage`, unscoped |
| `admin/signups` | `videos:manage` and `viewers:manage`, unscoped |
| `admin/captions` | `videos:manage`, per video under a group limit |
| `admin/portals` | owner |
| `peer` | a signed request naming an owner of this portal |

| Key (after `pvp:`) | Type | Shape | Written by | Limit |
|---|---|---|---|---|
| `playlists:{email}` | HASH | id → `{title, videoIds, groupId}` | `playlists.js` | deleted with the viewer |
| `groupplaylists:{group}` | HASH | playlist id → owner's address (never sent out) | `playlists.js` | deleted with the group page |
| `plans` | HASH | id → `{title, description, days}` | `plans.js` |  |
| `plan_progress:{email}` | HASH | plan id → `{started, done}` | `plans.js` | deleted with the viewer |
| `plan_reminders` | HASH | email → `push` or `email` | `plans.js` | deleted with the viewer |
| `plan_sent:{date}` | SET | addresses sent that day's reading | `planRemind.js` | 2 days |
| `together:{group}`, `together_here:{group}` | STRING, ZSET | what is playing and who leads; who is there | `together.js` | expire by themselves |
| `signups:{event}`, `attended:{event}` | ZSET, HASH | addresses by when they signed up; checked in | `signups.js` | deleted with the event |
| `live_questions:{event}`, `live_polls`, `live_votes`, `live_tally` | HASH ×3, ZSET | questions, polls, one vote each, totals | `liveAsk.js` | a month |
| `followed:{event}` | SET | addresses told of the recording | `liveFollow.js` | deleted with the event |
| `caption_draft:{video}:{language}` | STRING | a translation nobody has published | `captionWork.js` | a week |
| `prepared` | HASH | video id → when it was approved or set aside | `prepare.js` | deleted with the video |
| `imports`, `imports_busy`, `recordings_looked` | HASH, STRING ×2 | videos on their way in; who is tending them | `imports.js`, `recordings.js` | 30 days; seconds to minutes |
| `peer_nonce:{nonce}` | STRING | a linked portal's request already answered | `peers.js` | 10 minutes |

**Added last on 2027-01-02** (publishing, prayer, sermon notes, the rota, follow-up, search by meaning, voices, clips,
children, giving):

- **Hidden is the default, not a step.** A video uploaded while *New videos start hidden* is on is hidden because nobody
  published it (`reviewRules.js` `decide()`), enforced by `lib/groups.js` and by each public door. When `review` cannot be read
  and nothing is remembered, viewers see nothing rather than something unapproved. Staff who manage videos still see all.
- **Children's mode is enforced in `lib/auth0.js`**: `getSession()` answers null, so every guard refuses, including those
  of routes not yet written. Never import the Auth0 client from anywhere else, and use `getKid()` only for `/kids` and `/api/kids`
  and `getAnySession()` only for the region check and for starting the mode. `proxy.js` redirecting to `/kids`
  (`kidGate.js`) is a courtesy. A child gets what an ordinary viewer with the parent's groups gets, ∩ `kid_videos`, never the
  parent's role. `kidMode.js` has its own Redis client and no Node-only imports, because it runs in front of every request.
- **The follow-up list is announced.** `ActivityExtras.js` tells everyone while it is on; do not add to what it shows without
  changing that text. Leaders' browsers get a signed token for a person, never an address.
- **Nobody in the portal is shown who gave.** `/api/giving` asks Stripe about the caller only, by the customer id stored for them.
  Errors from Stripe are never passed on: they can quote the key.
- **`/api/cron/media` believes the storage zone, not the caller**, about whether a file was made.
- **A clip or a voice is published by a person**, after hearing or seeing it.

| Route | Guard |
|---|---|
| `prayer`, `outline`, `serving`, `meaning`, `voice`, `giving`, `kids-mode` | `requireViewerCtx` |
| `follow-up` | `requireViewerCtx`, then leader of that group |
| `kids` | `requireKidCtx`: children's mode only |
| `cron/media` | `CRON_SECRET` |
| `admin/publishing`, `admin/meaning`, `admin/kids` | `videos:manage`, unscoped; turning children on is an owner's |
| `admin/rota` | `videos:manage` and `viewers:manage`, unscoped |
| `admin/outlines`, `admin/voices`, `admin/clips` | `videos:manage`, per video under a group limit |
| `admin/followup` | `viewers:manage`, unscoped; turning it on is an owner's |
| `admin/prayer` | `comments:manage`, unscoped |
| `admin/giving` | owner |

| Key (after `pvp:`) | Type | Shape | Written by | Limit |
|---|---|---|---|---|
| `review` | HASH | `guard`, `periods` `[[from, to]]`, video id → `{state, groups, by, at}` | `review.js` | deleted with the video |
| `feature_settings` | HASH | `prayer`, `followup`, `family`, `giving` → their settings | `settings.js` |  |
| `prayers`, `prayed:{id}` | HASH, SET | requests; addresses of who prayed (never sent out) | `prayers.js` | newest 1,000; deleted with the viewer or group |
| `note_outlines`, `outline_answers:{email}` | HASH ×2 | video id → outline; video id → what someone filled in | `outlines.js` | deleted with the video; the viewer |
| `rota:{event}`, `rota_reminded:{event}` | HASH, SET | `roles`, and role:address → `{state, swap, by, at}`; who was reminded | `rota.js` | deleted with the event |
| `known_viewers`, `followup_notes`, `followup_done` | HASH ×3 | when each first appeared; private notes; last in touch | `followup.js` | deleted with the viewer |
| `meaning_index`, `meaning:{video}` | HASH, STRING | vectors of the whole video; of each 90 seconds | `meaning.js` | deleted with the video |
| `voices`, `clips`, `media_job` | HASH ×2, STRING | spoken translations; clips; when the workflow last asked | `mediaJobs.js` | deleted with the video, and their files |
| `kid_mode:{hash of session id}` | STRING | which child is using that browser | `kidMode.js` | 90 days |
| `kids:{email}`, `kid_progress:{email}`, `kid_pin:{email}` | STRING, HASH, STRING | children and a salted hash of the number; child:video → place; wrong tries | `family.js` | deleted with the viewer; 15 minutes |
| `kid_videos` | SET | videos marked as suitable | `family.js` |  |
| `givers` | HASH | address → Stripe customer id. No gift is stored | `giving.js` | deleted with the viewer |

**Verify with:** `npm test -- features languages scopedStaffRoutes`. `features.redis.test.js` runs every route above against a
real redis-server, and fails if a route built on `lib/portal.js` is not in its list.

## Sibling skills

| Skill | Use it for |
|---|---|
| `bunny-reference` | Exact signing-formula details, TUS headers, Bunny API endpoints |
| `config-and-data` | Redis key dictionary, env-var dictionary |
| `change-control` | The gates protecting the invariants above when you must change one |
| `failure-archaeology` | The incidents that forged these invariants (TUS 401 saga, CodeQL rounds, admin-gate regression) |
| `security-currency-campaign` | Remediation plan for the weak points in section C |

## Provenance & maintenance

- **Ground truth**: every code claim above was verified against the working tree at commit `739c54f` on 2026-07-10 by reading the cited files: `lib/auth.js`, `lib/bunny.js`, `lib/redis.js`, `lib/order.js`, `lib/ratelimit.js`, `lib/audit.js`, `lib/theme.js`, `pages/admin.js`, `pages/index.js`, `pages/_document.js`, `pages/api/theme.js`, `pages/api/progress.js`, `pages/api/videos.js`, `pages/api/admin/*.js` (all 10), `pages/watch/[shareId].js`, `pages/watch/video/[id].js`, `components/ResumablePlayer.js`, `next.config.js`, `vercel.json`, `.github/workflows/ci.yml`, `styles/globals.css`, `package.json`, and the founding doc `bunny-vercel-auth0-guide.md`. Commits `8e81183` (TUS 401 fix) and `eb4bcdd` (inline GUID sanitizer) verified in git history.
- **Session facts**: items marked "(session record, 2026-07-10, maintainer-confirmed)" — the email_verified lockout constraint and the 14-alert Dependabot deferral rationale — come from maintainer sessions, not from code, and cannot be re-derived by reading the repo.
- **Volatile facts** are date-stamped "(as of 2026-07-10)": route counts, rate-limit parameters, default homepage count, audit cap, which routes are rate-limited, dependency versions, and the absence of `middleware.js`/`app/`. Re-verify each against the tree before relying on it after significant changes.
- **2026-09-13 update (public videos, podcast feed)**: Decision 17 added. Verified against `lib/publicVideos.js`, `lib/publicWatch.js`, `lib/feedTokens.js`, `lib/podcastFeed.js`, `lib/podcastConfig.js`, `pages/watch/public/[id].js`, `pages/api/feed/[token].js`, `pages/api/feed-url.js`, `pages/api/admin/public-videos.js`, and the additive-only diff to `lib/bunny.js`. 294 vitest cases passing, lint and build green; feed enclosure playback UNVERIFIED against the live Bunny library.
- **2026-09-13 update (chapters, notes, access-request notices)**: Decision 16 added. Verified against `lib/videoMeta.js`, `lib/videoMetaStore.js`, `lib/accessRequestNotify.js`, `components/ResumablePlayer.js`, `pages/watch/video/[id].js`, `pages/api/videos.js`, `pages/api/admin/videos.js` and `pages/api/access-request.js`. 258 vitest cases passing, lint and build green.
- **2026-08-31 update (roles/groups follow-on)**: Decisions 14 and 15 added (opt-in email_verified enforcement; scheduled publish/expiry and access requests). Decision 2's `email_verified` invariant superseded in place with its original rationale retained. Verified against `lib/verification.js`, `lib/schedule.js`, `lib/accessRequests.js`, `pages/api/admin/{verification,access-requests}.js`, `pages/api/access-request.js`, and the re-gated `pages/api/admin/broadcast.js`. 209 vitest cases passing (including a new route-handler gate suite), lint and build green.
- **2026-08-30 update (v1.19.0, roles and groups)**: Decision 13 added; Decisions 2, 3 and 8 amended in place with their originals retained; invariants checklist extended; weak point #3 downgraded. Verified against `lib/roles.js`, `lib/groups.js`, `lib/auth.js`, `lib/maintenance.js`, all 18 files in `pages/api/admin/`, `pages/api/me.js`, `pages/api/videos.js`, `pages/api/collections.js`, `pages/api/progress.js`, `pages/api/theme.js`, `pages/admin.js`, `pages/index.js`, `pages/activity.js`, `pages/watch/video/[id].js`, and `pages/watch/[shareId].js`. `npm run lint`, `npm test` (62 passing) and `npm run build` all green at the time of writing.
- **When to update this skill**: whenever a decision in section A is deliberately changed (record the new rationale, don't delete the old one), a weak point in section C is remediated (move it to a "retired risks" note with the fixing commit), or a new invariant is forged by an incident (add it to B and cross-link `failure-archaeology`).
