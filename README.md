# Marine Video Portal

A private, invite-only video site built with **Next.js** (Pages Router), hosted on **Vercel**, using **bunny.net Stream** for video storage/playback, **Auth0** for login, and **Upstash Redis** (via Vercel Storage) for admin-managed settings, collections, share links, watch history, and the audit log.

Videos are never public: every play uses a **signed, time-limited bunny.net token** generated fresh on each request. Access is gated to an admin-managed list of approved viewers, with per-recipient private share links for one-off sharing.

## Architecture at a glance

- **No video bytes touch this server.** Uploads stream from the admin's browser straight to bunny.net over resumable TUS, authorized by a server-signed ticket — the Bunny API key stays server-side and never reaches the client.
- **Playback is always tokenized.** Each play uses a short-lived signed Bunny embed URL, so a raw, shareable video URL is never exposed.
- **Access is by email identity.** Admin, approved-viewer, and share-recipient checks all compare `session.user.email` against admin-managed lists.
- **All state lives in Redis.** Approved viewers, collections, custom ordering, share links, watch progress, My List, ratings, comments, transcripts, chapters, notes, schedules, roles, groups, push subscriptions, the theme, and the audit log are stored in Upstash Redis under the `pvp:` key prefix — editable live from `/admin`, no redeploy.

---

## How it works

- Visiting the site requires logging in via Auth0.
- Only **approved viewers** (managed live by an admin) see the video library. Everyone else sees a clear "not approved" message after logging in.
- The homepage shows the library — as a **thumbnail grid** when thumbnails are configured, otherwise a title list — with **search**, **collection filters**, and a **Continue watching** strip that resumes videos where the viewer left off. It's paginated and capped at an admin-controlled count.
- Clicking a video opens a watch page that plays it in a tokenized bunny.net embed and remembers playback position. Picture-in-Picture is enabled on every watch page, so a viewer can pop the player into a floating window and keep it playing while using other tabs/apps.
- An **Activity** page shows a viewer their own watch history; admins can also look up any approved viewer's history there.
- Admins manage everything from a tabbed **`/admin`** panel: upload videos, organize the library, manage viewers and share links, adjust the site's color palette, and view analytics and an activity log.
- `/admin` is gated **server-side** (redirects non-admins before any UI is sent) and every `/api/admin/*` route independently returns `403` for non-admins.
- The portal is an **installable PWA** — it can be installed as a standalone app on Windows, Mac, Android, and iOS off the same deployment. Admins get the full admin panel in the installed app too (the Admin button is shown for admin accounts everywhere, standalone or browser tab).

### What viewers get

The short version; [FEATURES.md](FEATURES.md) has the detail and the known gaps.

- **Watching** — resume where you left off, chapters that seek, a transcript
  in every language bunny.net produced, and a link to any moment (`?t=`).
- **Finding** — search across titles, notes and what was said (in every
  transcript language); by passage ("Philippians 2" finds "Phil 1:27–2:11"),
  by word form ("baptism" finds "baptized"), and **Browse by book**.
- **Keeping** — My List, continue-watching, a full watch history, and a
  private podcast feed.
- **Responding** — rate a video (only you see your vote) and **comment** under
  it (others see your account name, never your email).
- **When** — videos can be scheduled, repeat weekly ("Sundays 09:00–13:00"),
  or open early for one group.

---

## Tech stack

| Layer | Choice |
|---|---|
| Framework | Next.js 16 (Pages Router), React 18 |
| Hosting | Vercel |
| Video | bunny.net Stream (tokenized embeds, TUS resumable upload, collections, statistics) |
| Auth | Auth0 (`@auth0/nextjs-auth0` v4 — `lib/auth0.js`, routes served by `proxy.js`) |
| Data | Upstash Redis (`@upstash/redis`) via Vercel Storage |
| Rate limiting | `@upstash/ratelimit` |
| Push | Web Push / VAPID (`web-push`), opt-in |
| Error monitoring | Sentry (`@sentry/nextjs`), opt-in |
| Uploads | `tus-js-client` (browser → bunny.net) |
| Playback resume | `player.js` |
| Tests / CI | Vitest + GitHub Actions (lint + test + build) |

---

## Project structure

```
proxy.js                  Next 16 proxy: serves the Auth0 sign-in routes and refreshes sessions — no access decisions
pages/
  _app.js                 Session provider, theme bootstrap, idle-timeout mount
  _document.js            No-flash palette script (applies cached theme pre-paint)
  index.js                Homepage — thumbnail grid/list, search, collections, continue-watching, My List, Browse by book
  activity.js             Watch history — your own, or (admin) any approved viewer's
  admin.js                Tabbed admin panel (server-gated) — Videos/Viewers/Access/Shares/Settings/Activity/Analytics/Tools
  watch/
    [shareId].js          Individual private-link watch page (view + playback tracking)
    bundle/[bundleId].js  Consolidated listing of everything currently shared with one recipient
    video/[id].js         Watch page for approved viewers — resume, chapters, passages, transcript, rating, comments
    public/[id].js        The one route that serves a video with no login at all
  api/
    videos.js             Page of videos for approved viewers (search incl. passages, word forms and transcripts;
                          collection filter; ?index=books for Browse by book; rate-limited)
    collections.js        Collection list for the homepage filter (approved viewers)
    progress.js           Per-viewer playback progress / watch history
    mylist.js             The viewer's own saved queue
    rating.js             The viewer's own rating of one video
    comments.js           Comments under a video — list / add / delete (author or comments:manage)
    series.js, my-notes.js, watched.js, required.js, live.js, digest.js,
    search-moments.js, comment-report.js, browse.js, handouts.js, course.js, groups.js,
    live-chat.js, language.js, ask.js, media.js, nav.js, watch-extras.js
                          Viewer routes of lib/features (below)
    playlists.js, picks.js, plans.js, together.js, live-ask.js, checkin.js
                          Viewer routes of lib/features (below)
    peer.js               Signed requests from a linked portal; 404 to everyone else
    prayer.js, outline.js, serving.js, follow-up.js, meaning.js, voice.js, giving.js, kids-mode.js
                          Viewer routes of lib/features (below)
    kids.js               The only route that answers in children's mode
    cron/media.js         What the clips and voices workflow asks for and reports
    cron/daily.js         Event reminders, the weekly email, the weekly backup (CRON_SECRET)
    cron/audio.js         What the nightly audio workflow asks and reports (CRON_SECRET)
    assetlinks.js         /.well-known/assetlinks.json for a packaged Android app; public
    unsubscribe.js        Stops the weekly email from its signed link — no session, POST only
    transcript/[id].js    One video's transcript (?lang= for another language)
    app-icon/[size].js    The app icon at 180 / 192 / 512 (admin-set, or redirects to the built-in file)
    monitor.js            Query Monitor process stats
    cron/
      transcripts.js      Scheduled job: collect finished transcriptions (CRON_SECRET-gated, 404 without it)
    me.js                 Current user's capabilities, and whether they are an owner (any logged-in user)
    manifest.js           PWA manifest, generated so it carries the admin-set portal name
    feed-url.js           A viewer's own podcast feed URL (get / rotate)
    feed/[token].js       Per-subscriber podcast RSS — no session, token-identified
    feed/[token]/[file].js  One episode's artwork
    access-request.js     Submit/read your own access request (any logged-in user)
    theme.js              Public GET palette + portal name; admin POST to update either
    share/[shareId]/track.js  Records player.js playback events (play/progress/completed) for a share link
    push/
      subscribe.js        Store a viewer's Web Push subscription
      unsubscribe.js      Remove a Web Push subscription
    admin/
      videos.js           List (ordered, with watermark mode) / rename / set-collection / set-watermark-mode /
                          schedule / chapters / notes / delete (single or bulk)
      viewers.js          List (with last-seen) / add (single or bulk) / remove
      settings.js         Homepage video count, portal name
      geo.js              Geo whitelist enforcement toggles (lists are env-only)
      maintenance.js      Clean up stale data + rebuild rating totals
      transcribe.js       Queue bunny.net Transcribe AI (optionally with chapter suggestions) / ingest the result
      app-icon.js         Set or reset the app icon (admin-only)
      watermark.js        Global watermark default + exemption list (add/remove)
      order.js            Custom homepage video order
      share.js            Bulk share creation — N videos × M recipients, optional watermark override (rate-limited)
      shares.js           List / bulk resend / bulk revoke / extend expiry (single or bulk)
      private-list.js     Per-video private access list — list / diff-add (share + optional email) / remove (revoke)
      upload.js           Create Bunny video + signed TUS auth, optionally granted to groups (rate-limited)
      collections.js      Create / list / delete collections
      audit.js            Recent admin actions
      analytics.js        Views, watch time, 30-day chart, most-watched
      video-analytics.js  Per-video rollup of existing share tracking (shares, recipients, views, completion)
      broadcast.js        Send a manual push broadcast to viewers + admins
      roles.js            Custom roles: create/edit/delete, and who holds them (roles:manage)
      groups.js           Viewer groups — CRUD, membership, collection/video grants
      access-requests.js  Review access requests — approve (adds the viewer) / deny / dismiss
      public-videos.js    Mark a single video viewable without a login (admin-only)
      verification.js     Optional email_verified enforcement toggle + blast-radius report
components/
  AppShell.js             Header/layout shell
  IdleTimeout.js          30-minute inactivity auto sign-out
  ResumablePlayer.js      Wraps the Bunny embed via player.js for resume + progress
  SharePlayer.js          Wraps the Bunny embed on share-link pages, reports play/progress/completed
  Watermark.js            Tiled, non-interactive viewer-email overlay shown when the layered setting resolves "on"
  NotifyButton.js         Per-device push opt-in/out toggle
  BrandingProvider.js     Supplies the portal name to every page (localStorage-seeded)
  TranscriptPanel.js      Searchable, seekable transcript with a language picker
  Comments.js             Comments under a video
  RatingButtons.js        The viewer's own 👍/👎
  SaveToListButton.js     Add to / remove from My List
  QueryMonitor.js         Opt-in floating performance panel
  icons.js                Inline SVG icons
lib/
  auth0.js                Auth0 v4 client: keeps /api/auth/* URLs and the AUTH0_ISSUER_BASE_URL / AUTH0_BASE_URL env names
  auth.js                 isAdmin(email) — the ADMIN_EMAILS floor check
  capabilities.js         The capability catalog and the pure role rules (no escalation, union)
  roleMigration.js        Carries the old Admin / Manager grants onto custom roles
  roles.js                Resolves what someone may do; requireCapability() guard for every admin route
  groups.js               Viewer groups and the access resolution that gates the library
  accessRequests.js       Self-serve access requests (never grants — the admin route does)
  schedule.js             Per-video publish/expiry windows, weekly repeat, per-group windows
  uploadGrants.js         Which groups a new upload is granted to
  verification.js         Opt-in email_verified enforcement (off by default, staff-exempt, fails open)
  bunny.js                Bunny API: list/create/update/delete videos, collections, TUS signing,
                          signed embed URLs, thumbnail URLs (token-signed), statistics
  redis.js                Upstash Redis connection + key prefix helper k()
  order.js                Apply custom video order (new uploads float to top, newest first)
  theme.js                Palette presets, validation, CSS-variable mapping
  branding.js             Portal name default + validation (pure, client-safe)
  videoMeta.js            Chapter parsing/formatting + note cleaning (pure, client-safe)
  videoMetaStore.js       Chapters and notes Redis read/write (server only)
  aiChapters.js           bunny.net's AI chapter suggestions, in this repo's chapter shape
  captions.js / captionsStore.js       WebVTT parsing + transcript search; stored transcripts (every language), collect lock
  transcribeQueue.js      Which queued transcriptions to check, and when to give up
  transcriptCollect.js    Collects finished transcriptions (admin list + scheduled job)
  cronAuth.js             CRON_SECRET check for scheduled-job routes (constant-time)
  scripture.js            Scripture references in titles and notes ("Phil 2:1-11")
  stem.js                 Word stems for search ("baptism" ~ "baptized")
  searchLink.js           Links that open the library already searched
  timestampLink.js        Links that start a video at a moment (?t=)
  mylist.js / mylistStore.js           My List
  ratings.js / ratingsStore.js / ratingScripts.js   Per-viewer ratings; Lua keeps totals equal to votes
  comments.js / commentsStore.js       Comments: rules (pure) and storage (atomic per-video cap)
  portal.js               What lib/features needs from this portal: access, library, groups, mail
  features/               Series, notes, required viewing, live events, weekly email, spoken passages,
                          transcript corrections, exports, backup, tags, handouts, courses, group pages,
                          live chat, listening, languages, AI. The same files in all three portals.
  appIcon.js / appIconStore.js         The admin-set app icon (validated, stored as PNGs)
  maintenance.js          Sweeps for stale per-viewer and share data
  geo.js                  GEO_WHITELIST / ADMIN_GEO_WHITELIST enforcement
  monitor.js / monitorClient.js        Query Monitor, server and browser halves (opt-in)
  accessRequestNotify.js  Best-effort email/push when an access request arrives
  publicVideos.js         Which videos are viewable without a login (fails CLOSED)
  publicWatch.js          The whole access decision behind the public watch route
  feedTokens.js           Per-subscriber podcast feed tokens (mint/rotate/revoke)
  podcastFeed.js          RSS 2.0 + iTunes feed generation (pure)
  podcastConfig.js        Whether the podcast feed is configured at all (pure)
  brandingStore.js        Portal name Redis read/write (server only)
  audit.js                Append-only admin action log (capped)
  push.js                 Web Push helpers (VAPID send, announce-once guard, self-pruning)
  mail.js                 Resend email helper for share/bundle emails (inert without RESEND_API_KEY)
  shareBundle.js          Share-record helpers, grace-period TTL/expiry, and per-recipient bundling
  ratelimit.js            Sliding-window limiters — flood guard, costly (10/h), writing (30/h); all fail open
  watermark.js            Layered watermark resolution (exemption > share > video > global default)
  __tests__/              Vitest suite — pure logic, every API route's gate (apiGates.test.js proves each
                          pages/api/admin/* route rejects callers without its capability), and the Lua
                          scripts against a real redis-server (CI installs one)
public/
  sw.js                   Service worker (caches only icons)
  icon-192.png / icon-512.png / apple-touch-icon.png / icon.svg   Default app icons
styles/globals.css        Design system (dark glassmorphism, gradient accents, Inter)
instrumentation.js        Sentry server/edge init hook (opt-in)
instrumentation-client.js Sentry browser init (opt-in)
sentry.{server,edge}.config.js   Opt-in Sentry init (inert without a DSN)
next.config.js            Wrapped with withSentryConfig; security headers
vercel.json               The daily scheduled job (/api/cron/transcripts)
vitest.config.js          Test config (node env + dummy env)
eslint.config.mjs         ESLint 9 flat config (next/core-web-vitals + no-undef on server AND page code)
.github/workflows/ci.yml  Lint + test + build on push/PR to main
```

---

## Environment variables (Vercel → Settings → Environment Variables)

### Required

| Key | Description |
|---|---|
| `AUTH0_SECRET` | Random 32-byte hex string encrypting the session cookie. Generate at generate-secret.vercel.app/32. |
| `AUTH0_BASE_URL` | Exact site URL, e.g. `https://your-app.vercel.app` (no trailing slash). |
| `AUTH0_ISSUER_BASE_URL` | Auth0 domain with `https://`, e.g. `https://your-tenant.us.auth0.com` (no trailing slash). |
| `AUTH0_CLIENT_ID` | From the Auth0 application settings. |
| `AUTH0_CLIENT_SECRET` | From the Auth0 application settings. |
| `BUNNY_LIBRARY_ID` | bunny.net Stream library ID. |
| `BUNNY_API_KEY` | bunny.net Stream library API key (server-side only). |
| `BUNNY_TOKEN_AUTH_KEY` | bunny.net library's Embed View Token Authentication key (Security tab). |
| `ADMIN_EMAILS` | Comma-separated admin emails, e.g. `you@example.com,other@example.com`. |
| `KV_REST_API_URL` / `KV_REST_API_TOKEN` | Auto-injected when a Redis/Upstash database is connected via Vercel's Storage tab. |

### Optional

| Key | Description |
|---|---|
| `BUNNY_CDN_HOSTNAME` | Library CDN/pull-zone host (e.g. `vz-xxxx-xxx.b-cdn.net`). **Required for thumbnails** — without it the homepage falls back to the title list. |
| `BUNNY_CDN_TOKEN_KEY` | Pull zone's URL Token Authentication key. Only needed if it differs from `BUNNY_TOKEN_AUTH_KEY` and "Block Direct URL File Access" is on. |
| `SENTRY_DSN` / `NEXT_PUBLIC_SENTRY_DSN` | Enable Sentry error capture (server / client). Inert if unset. |
| `SENTRY_ORG` / `SENTRY_PROJECT` / `SENTRY_AUTH_TOKEN` | Enable Sentry source-map upload during build. |
| `NEXT_PUBLIC_VAPID_PUBLIC_KEY` / `VAPID_PRIVATE_KEY` | Enable **push notifications** (new-video announcements + admin broadcasts). Set **both** to turn the feature on; leave unset and the "Notify me" button and broadcast form stay hidden. Generate a keypair with `npx web-push generate-vapid-keys`. `NEXT_PUBLIC_VAPID_PUBLIC_KEY` is baked in at build time — changing it needs a rebuild, not just a restart. |
| `VAPID_SUBJECT` | Contact URI for push (a `mailto:` address or https URL). Defaults to `mailto:<first ADMIN_EMAILS entry>`. |
| `CRON_SECRET` | Optional. Switches on the daily job (`/api/cron/daily`: event reminders, the weekly email, the backup) and the scheduled transcript collector (`/api/cron/transcripts`, scheduled daily in `vercel.json`). 16+ random characters (**secret**); Vercel sends it to the job automatically. Unset → the route answers 404. |
| `RESEND_API_KEY` | Enable **emailing share links** to their recipient (via [Resend](https://resend.com)). Unset → the "Email the link" checkbox and "Resend email" button stay hidden and nothing is ever sent. |
| `MAIL_FROM` | From address for share-link emails, e.g. `Marine Video Portal <share@yourdomain.com>` (must be a Resend-verified sender). Defaults to `onboarding@resend.dev` for testing. |
| `GEO_WHITELIST` | Comma-separated ISO country codes (e.g. `US,CA,GB`) allowed for **viewers**, when the viewer geo toggle is switched on in the Settings tab (that toggle defaults to off). Read-only in the admin panel; edit here and redeploy to change the list. |
| `QUERY_MONITOR_ENABLED` | Enable the **Query Monitor / performance panel** (Redis query count & timing, memory, render time) shown as a floating widget on every page, for logged-in users. Set to `true` (also accepts `1`/`on`/`yes`, and surrounding whitespace/casing is ignored) to turn it on; unset or falsey and no widget appears and nothing is instrumented. This single variable controls both halves — the browser asks the server whether it's on, so **no rebuild is needed to toggle it**, just a redeploy/restart to pick up the new env value. The admin Settings tab shows the current state. |
| `ADMIN_GEO_WHITELIST` | Same, but for **admins** — a separate list, separate toggle (also off by default). Gates both video watch pages and the `/admin` panel itself for admin accounts. |
| `ADMIN_GEO_BYPASS_EMAILS` | Comma-separated admin emails that always skip the admin geo check, regardless of country or the toggle. Arm this **before** traveling — it's a standing safety net, not an in-the-moment fix, since env var changes need a redeploy. |
| `EMAIL_VERIFIED_BYPASS_EMAILS` | Comma-separated emails that always skip the optional email-verification check, regardless of the toggle. Staff (owners and anyone holding a role) are exempt unconditionally and don't need listing. Env changes need a redeploy, so set this *before* enabling enforcement. |

### File storage, backups, audio, AI and Android

All optional; each feature stays hidden or says what is missing until its settings are there.

| Variable | What it does |
|---|---|
| `BUNNY_STORAGE_ZONE` | Name of a bunny **Storage** zone (not the Stream library). With the key, switches on handout uploads. This portal keeps to the folder `pvp/`, so portals can share a zone. |
| `BUNNY_STORAGE_KEY` | The zone's password (**secret**), under *FTP & API access*. |
| `BUNNY_STORAGE_HOST` | The host shown there, if the zone is not in the default region (`storage.bunnycdn.com`). |
| `BACKUP_KEY` | 16+ characters (**secret**). Switches on the weekly encrypted backup, together with storage and `CRON_SECRET`. **Keep a copy outside the portal: without it no backup can be opened.** |
| `BUNNY_AUDIO_HOSTNAME` | Host of a pull zone connected to the storage zone; serves the audio files. |
| `BUNNY_AUDIO_TOKEN_KEY` | That pull zone's token authentication key (**secret**). Required: turn token authentication **on** first, because the same zone holds the handouts and backups. |
| `ANTHROPIC_API_KEY` | (**secret**) Switches on *Ask the library* and summary drafts. |
| `AI_MODEL` | Another Claude model. Default `claude-opus-5-6`, which needs 30-day data retention; an organization with zero data retention should set `claude-opus-5-5`. |
| `AI_DAILY_LIMIT` | AI uses a day for the whole portal (a question or a draft). Default 200. |
| `ANDROID_APP_ID`, `ANDROID_CERT_SHA256` | Package name and signing certificate fingerprint(s) of a packaged Android app. Publishes `/.well-known/assetlinks.json`; 404 without both. |
| `CLOUDFLARE_ACCOUNT_ID`, `CLOUDFLARE_STREAM_TOKEN` | Account id and an API token that can edit Stream (**secret**). Fetches recordings of events streamed by Cloudflare. |
| `VIMEO_TOKEN` | A Vimeo access token that may read your private videos and their files (**secret**). Vimeo gives files only to some paid plans. |
| `PEER_PORTALS` | The linked portals, as `Name\|https://address, Name\|https://address`. The same list can be used in each; a portal leaves itself out. |
| `PEER_SECRET` | 32+ random characters (**secret**), **the same in every linked portal**. Whoever has it can act as an owner in all of them. |
| `VOYAGE_API_KEY`, `VOYAGE_MODEL` | A Voyage AI key (**secret**), which turns on searching by meaning. The model is `voyage-4` unless set; after changing it, press *Start over* in Tools. |
| `STRIPE_SECRET_KEY` | Your Stripe secret key, or a restricted one (**secret**), which makes giving possible. |

After adding or changing any variable, **redeploy** — changes only apply to new deployments.

---

## One-time setup checklist

1. **bunny.net** — create a Stream library, enable **Embed View Token Authentication**, upload videos (or upload them from `/admin` later). Note the CDN/pull-zone hostname for `BUNNY_CDN_HOSTNAME` if you want thumbnails.
2. **Auth0** — create a Regular Web Application. Set Allowed Callback URLs / Logout URLs / Web Origins to the exact production domain. **Disable open sign-ups** (Authentication → Database → "Disable Sign Ups") and add people manually under User Management → Users, so strangers can't self-register. (Because access is by email identity, this is the primary guard against someone self-registering as an approved/admin address.)
3. **Vercel** — import the GitHub repo, connect a Redis/Upstash database under Storage, add the environment variables above, deploy.
4. Log in with an `ADMIN_EMAILS` account → `/admin` → set the homepage video count, add approved viewers, upload/organize videos, pick a palette.

---

## Local development

Node/npm are **not required** to deploy (Vercel installs everything), but they're handy for local work and verification. Node 18+ recommended.

```bash
npm install       # install dependencies
npm run dev       # local dev server at http://localhost:3000
npm run lint      # ESLint (next/core-web-vitals)
npm test          # Vitest suite (unit + real-Redis script tests)
npm run build     # production build
```

You'll need the environment variables above in a local `.env.local` to run against real services.

### CI

Every push / PR to `main` runs [`.github/workflows/ci.yml`](.github/workflows/ci.yml): **lint → test → build**. A broken build fails the check before Vercel deploys it. Consider enabling branch protection to require the check on PRs.

---

## Admin panel (`/admin`)

Tabbed layout, gated server-side to staff. Each person sees only the tabs their capabilities open:

- **Videos** — upload (drag-and-drop, progress, cancel/retry), rename, delete, drag-to-reorder, search, encoding-status badges, per-video collection assignment, a per-video **watermark override** (Default/Always/Never), a collapsible **per-video analytics** panel, a per-video quick private share form (any number of recipient emails at once, a viewer-**tag** picker to add a whole tagged group in one click, its own watermark selector, and an optional **"email the link(s) to the recipient(s)"** checkbox when email is configured), and a collapsible **Private list** panel per video (a persistent, editable access list, also with a tag picker — see below). a **Schedule** panel (publish/expiry, an optional **weekly repeat**, and **per-group windows** — see "Scheduled publish and expiry"), **Chapters** and **Notes** editors, and a **Transcribe** button (bunny.net Transcribe AI, optionally with **suggested chapters** to review before saving; the price is shown beside it). The upload form lets you tick which **groups** can see the new video. Multi-select checkboxes for **bulk delete** and **bulk collection assignment**. Also a Collections manager (create/delete).
- **Viewers** — add/remove approved emails, **bulk add** (paste a list), per-viewer **tags** (e.g. "Team A") for grouping, and each viewer's **last-seen** time. **Removing someone deletes what was recorded about them**: watch history, saved list, votes (taken back out of the totals) and comments on every video. That happens first, so if it fails they stay listed and you can try again. Staff — owners and anyone holding a role — keep their data, since removing them from the list doesn't remove their access.
- **Access** — **Access Requests** (approve or deny people who asked to be let in), **Roles** (`roles:manage`: create custom roles from the capability list and choose who holds them) and **Viewer Groups** (create a group, add/remove members, tick the collections and individual videos it grants). See "Roles and groups" below. The tab badge shows pending requests.
- **Shares** — a **bulk-share** form (pick any number of videos × any number of recipients — every pair gets its own link, one email per recipient, with its own watermark selector); every active private link with recipient, expiry, **view count/last-viewed**, **playback status** (plays, furthest % watched, completed), and a durable **"Copy bundle link"** button when the link is part of a bundle; multi-select checkboxes for **bulk resend / bulk revoke / bulk un-revoke / bulk extend / bulk delete permanently**; and per-link **extend**, **un-revoke** (restore a revoked link in place), and **delete permanently** (only allowed once a link is already revoked).
- **Settings** (admin-only) — **email verification** (off by default, with a panel showing exactly who enabling it would block — see "Optional email verification" below), homepage video count, the **portal name** and **app icon**, the site **color palette** (7 presets + custom, applied to all visitors), the **watermark global default** and its exemption list, the **geo location whitelist** on/off toggles (viewer and admin, each off by default, country lists shown read-only), a **push broadcast** composer, **Clean up stale data** (sweeps expired bundles, dead share entries and removed viewers' leftovers, and rebuilds the 👍/👎 totals from the votes), and a content-protection info panel.
- **Activity** — the most recent admin actions (add/remove viewer, role create/edit/delete and assignment, group create/update/delete and membership changes, share create/revoke/un-revoke/delete, video rename/delete/reorder, settings, palette, collections).
- **Analytics** — total views, 30-day views, watch time, video count, a 30-day views chart, a most-watched list, and a **per-video analytics** list (shares, recipients, views, started, completed + rate, avg progress) rolled up from existing share data.
- **Tools** — series, required viewing, live events, all comments, transcript corrections, drop-off, CSV exports and
  backup; each for those who hold its capability (see "Series, live events, the weekly email and staff tools").

---

## Installing as an app (PWA)

The site is installable as a standalone app off the live deployment — no app store, no separate build:

- **Windows / Mac (Chrome or Edge):** open the site → click the install icon in the address bar → **Install**.
- **Android (Chrome):** menu → **Install app** / **Add to Home screen**.
- **iOS (Safari):** **Share** → **Add to Home Screen**.

The installed app is the **full portal** — admins see the Admin button and can manage everything from the installed app, exactly as in a normal browser tab. Login is unchanged (same site, same Auth0 flow). App icons are provided as PNG (192/512 + a 180px Apple touch icon) and SVG, so home-screen/taskbar icons render cleanly on all platforms including iOS. The service worker caches only the app icons and manifest (never authed pages, API, or video), so the app still needs a connection to use.

---

## Push notifications (opt-in)

Push is completely **inert unless both `NEXT_PUBLIC_VAPID_PUBLIC_KEY` and `VAPID_PRIVATE_KEY` are set** — with no keys, the "Notify me" button and broadcast composer never appear and nothing is ever sent.

- **New-video announcements** — a video is announced once it finishes encoding, and only if it was uploaded recently (so enabling push never back-blasts the existing library). An atomic Redis guard ensures each video is announced exactly once even across concurrent admin polls.
- **Manual broadcasts** — admins can send a custom push to everyone from the Settings tab.
- **Targeted & self-cleaning** — sends reach only currently-approved viewers and admins; a removed viewer stops receiving them, and dead subscriptions (HTTP 404/410) are pruned automatically.

Generate a keypair with `npx web-push generate-vapid-keys`.

---

## Emailing share links (opt-in)

Share links can be delivered to their recipient by email through [Resend](https://resend.com), and re-sent later from the Shares tab. Like push, the feature is **inert unless `RESEND_API_KEY` is set** — with no key, the "Email" checkboxes and "Resend email" buttons never appear and nothing is ever sent, so the admin simply copies links by hand as before.

- **On create** — the bulk-share form (or a video's quick-share form) emails each recipient once, listing only their own links.
- **Resend** — every active link in the Shares tab has a "Resend email" button that re-delivers it to the original recipient (rate-limited, like link creation); it can also be done in bulk for several selected links at once.
- **Best-effort** — a mail failure never blocks link creation; the link is stored either way and can be copied or resent.

Set `RESEND_API_KEY` and (recommended) `MAIL_FROM` to a Resend-verified sender. Emails are sent server-side via Resend's REST API — no extra dependency, nothing built into the client bundle.

---

## Bulk sharing, bundles, and expiry extension

- **Bulk share** — the Shares tab's bulk-share form takes any number of selected videos and any number of recipient emails. Every (video, recipient) pair gets its own **independently revocable** private link. Each recipient is emailed **once** listing only their own links, never anyone else's.
- **Bundles ("same email, same place")** — once a recipient has 2 or more active links (from one bulk action, or accumulated one at a time over separate actions), they're grouped into one **bundle**: a single listing page (`/watch/bundle/[id]`) showing everything currently shared with that email, gated by the exact same Auth0-login + email-match check as an individual link. A bundle is a pure grouping of link IDs — it never caches a link's title or status, so revoking, expiring, or extending one member shows up on the bundle page instantly. A brand-new recipient's first-ever link still gets a simple standalone email; from their second link onward, every notification becomes one consolidated "here's everything currently active for you" email instead of a new standalone one. Pre-existing (pre-bundling) links for the same email are swept into the bundle automatically the first time it forms.
- **View and playback tracking, per link** — every link tracks its own **view count and last-viewed time** (server-recorded on each page load), plus real playback signal reported by the Bunny embed's player.js events: **plays**, **furthest % watched**, and **completed**. A page view alone (opening the link) is tracked separately from actually pressing play, so you can tell who opened a link versus who watched it.
- **Extend** — push a link's expiry out in place (same URL, no new link, no re-notification) instead of revoking and re-sharing. Works even on a link that's already lapsed but wasn't revoked (it extends from now, not from the stale old expiry); a genuinely revoked link can't be "extended" back to life, since revoking deletes it outright. Extending a bundled link also extends the bundle's own expiry so the bundle page doesn't lapse before its members do. Extend is available per-link or in bulk across several selected links.
- **Grace period, not instant deletion** — a link's Redis record now outlives its logical expiry by 30 days before it's actually purged, specifically so an admin can still notice and extend an expired-but-not-revoked link. Viewer-facing pages and APIs still treat it as expired the moment its `expiresAt` passes; only the underlying record sticks around a while longer.

---

## Private access list per video

Every video's **Videos** tab row has a collapsible **Private list** panel — a YouTube/Drive-style "share with specific people" list, layered on top of the Share/Bulk Share machinery above rather than a separate system. It shows everyone currently listed for that video and a form to add more:

- **Persistent and editable** — the panel stays put on the row; open it any time to see or change who has access, instead of generating a one-off link you have to go find again.
- **A list member is a share record, but the list only knows its own** — under the hood, adding someone creates a normal share (`lib/shareBundle.js`), tagged `privateList: true` so the list can tell its own tokens apart from anything else. Every membership check (who's shown, what "already on the list" means, what "remove" revokes) filters on that tag — the list never looks at, and never touches, a share it didn't create.
- **Adding only affects new people** — paste in any number of emails (comma/space/newline-separated), or use the **"Add viewers tagged…" picker** to add everyone carrying a given tag in one click (same picker as Bulk Share); only the ones *not already active on this list* get a new share (and a notification, if enabled). Emails already on the list are left completely alone: no duplicate share, no re-sent email. If that video/email pair already has a *separate* share from Create Link or Bulk Share, the list can't see it — adding here still creates a brand-new, independently-revocable token alongside it.
- **"Notify new people by email" checkbox** — on by default, matching Google Drive/YouTube's own sharing dialogs. Unchecking it still creates a fully live share for every newly added email — they just aren't emailed about it; the admin can share the link by hand or resend the notification later from the Shares tab.
- **Removing revokes only the list's own token, immediately** — taking an email off the list soft-revokes the one share the list itself created for that video/email. Any other active share to that same video/email — from Create Link, Bulk Share, or a stray earlier one — is untouched; "remove" is never a global "cut off this person's access to this video" action, since the list can only revoke what it made. Removing from one video's list never affects any other video's list either. If the removed share was part of a bundle, only that one video quietly drops off the bundle page next load — every other bundled video is unaffected. Adding that email back later is a **fresh invite**: a brand-new share and (if notifications are on) a new email, since the revoked one no longer counts as "on the list."
- **Expiry** — list shares use the same 30-day expiry cap as every other share (`private-list.js`'s `MAX_HOURS`); extend one in place from the Shares tab if it's about to lapse, same as any other link.

---

## Watermarking

Playback can overlay the logged-in viewer's own email as a faint, tiled, non-interactive overlay — a deterrent against screen-recording or redistribution, not an access control. It's purely CSS on top of the player (there's no change to the Bunny embed itself, and none of the signing formulas are touched): if nothing resolves "on," the overlay simply isn't rendered, so playback is never at risk from this feature.

The setting is **layered**, most specific wins, and an exemption always overrides everything:

1. **Exemption** _(Settings tab)_ — an admin-managed list of emails (viewer or admin) who are never watermarked, full stop.
2. **Per-share** _(Shares tab, both the single- and bulk-share forms)_ — Default / Always / Never, set when the link is created.
3. **Per-video** _(Videos tab)_ — Default / Always / Never, per video.
4. **Global default** _(Settings tab)_ — the fallback when nothing more specific is set.

"Default" at the share or video layer means *not explicitly set* — only `Always`/`Never` are ever stored, so most shares and videos simply inherit whatever the layer below them resolves to.

---

## Geo location whitelist

Restricts video access by country, detected from Vercel's `x-vercel-ip-country` header (populated on every serverless function invocation on Vercel's network — no external geolocation API, no middleware). There are **two independent whitelists**:

- **Viewers** — `GEO_WHITELIST` (comma-separated ISO country codes), gated by its own on/off toggle in the Settings tab. Covers the video list, direct watch pages, and private share links.
- **Admins** — `ADMIN_GEO_WHITELIST`, a *separate* list with its own toggle. Covers the same video pages **and** the `/admin` panel itself for admin accounts.

Both toggles default to **off**, so a fresh deployment behaves exactly as before until an admin opts in. The country lists themselves are env-configured (deploy-time) and shown **read-only** in the panel — only the toggles are live-editable.

A country that can't be determined (local development, a non-Vercel host, a missing header) always **fails open** — it's never blocked, the same fail-open philosophy the rate limiter already uses.

**`ADMIN_GEO_BYPASS_EMAILS`** lets specific admin emails skip the admin geo check entirely, regardless of country or the toggle. This is a standing safety net an admin arms *before* traveling, not an in-the-moment fix — changing it (or `ADMIN_GEO_WHITELIST`, or the toggle, since all env var changes need a redeploy to take effect) is slower than the Redis-backed toggle alone. If an admin is ever locked out of `/admin` by their own whitelist, recovery is: edit the relevant env var (or disable the toggle) in Vercel, then redeploy.

---

## Portal name and icon

The portal's name is **adjustable from Admin → Settings → Appearance**. It appears in the page header, the browser tab title, the installed PWA's name, push notification titles, and share emails. Leaving the field blank resets it to the default (`Marine Team`).

It's stored in Redis (`pvp:site_name`) and served by the already-public `GET /api/theme`, so the login page shows the right name before anyone signs in. The PWA manifest is generated at `/api/manifest` rather than being a static file, so an installed app picks up a rename.

Two deliberate details:

- The name is **not** part of the no-flash pre-paint script in `_document.js`. That script stays colors-only and hex-validated — it's the app's only `dangerouslySetInnerHTML`, and interpolating an admin-supplied string into it would make it an XSS gadget on every page load. The name is cached under its own `localStorage` key and rendered through React, which escapes it.
- `MAIL_FROM` still wins for the email sender when it's set; the portal name only supplies the default display name.

The default app icon is a **play mark** (`public/icon.svg`, with PNGs rendered from it at 192/512/180). It's deliberately generic rather than themed to any particular name, since the name is adjustable.

**You can replace it without a redeploy** from the same Appearance section: choose any image and the browser crops and resizes it to 180/192/512 PNGs. The server trusts none of that — it accepts only a PNG of exactly the size it's filed under, under a byte cap, and never SVG — and serves it at `/api/app-icon/<size>`, falling back to the built-in files when none is set. The manifest, the iOS touch icon, push notifications and the podcast feed's cover all use it; **Reset to default** removes it. Installed apps pick up a new icon the next time the device refreshes them. If you regenerate the PNGs after editing the SVG, note the content sits inside the central ~62% maskable safe zone, and the Apple touch icon is rendered full-bleed because iOS applies its own rounding.

---

## Roles and groups

### Roles

Roles are **custom**. From **Admin → Access → Roles** (anyone holding `roles:manage`), you create a role, name it, and tick the capabilities it carries; then you give people any number of roles, and they can do everything their roles allow between them.

| Capability | What it allows |
|---|---|
| `videos:manage` | Upload, rename, delete, order and schedule videos; collections, transcripts, chapters and notes |
| `shares:manage` | Create and revoke share links and private lists |
| `viewers:manage` | Approve, remove and tag viewers; answer access requests; see commenters' emails |
| `groups:manage` | Create, rename and delete groups and choose what they can see (changing *who is in* a group also needs `viewers:manage`) |
| `comments:manage` | Remove any viewer's comment |
| `analytics:read` | Analytics and viewers' watch history |
| `audit:read` | The Activity log |
| `settings:manage` | Settings (palette, homepage, geo, watermark, maintenance, email verification, app icon), public links and push broadcasts |
| `roles:manage` | Create roles and decide who holds them |

**Staff** means anyone who holds at least one capability. Staff can open `/admin` — they see only the tabs their capabilities open — and watch the whole library whatever their groups say. Everyone else is a viewer.

- **`ADMIN_EMAILS` are owners.** They hold every capability, always, without Redis being read; they cannot be given roles or have anything taken away from the UI. That's the lockout-recovery path: fix the env var in Vercel and you are back in.
- **No escalation.** You can only create, edit, delete, give or take away a role whose capabilities you hold yourself. Capabilities you don't hold are greyed out in the editor, and the server refuses them anyway. Owners hold everything, so this never limits them.
- **A role approves.** Giving someone a role also adds them to the approved viewers (and taking every role away leaves them a viewer). Because that lets someone into the library, giving a role to someone who isn't approved yet needs `viewers:manage` too.
- **Someone can always manage roles.** The API refuses any change that would leave nobody holding `roles:manage`. With `ADMIN_EMAILS` set this can never bite, because owners always hold it.

Roles live in Redis (`pvp:roles`, `pvp:user_roles`), so they change live, no redeploy. Routes name a capability, never a role; the catalog is `lib/capabilities.js`, and a capability no route enforces can't be added from the UI.

**Limiting someone to certain groups.** When you choose someone's roles you can tick **Limit to certain groups** and pick one or more viewer groups. Their roles then reach only those groups: the people in them, and the videos those groups grant (directly or through a collection). Roles still decide *what* they may do; the limit decides *where*. Setting a limit needs `roles:manage` and no limit of your own, and owners can never be limited.

- **The portal-wide capabilities go.** A limited person never holds `settings:manage`, `roles:manage` or `audit:read`, whatever their roles say.
- **They can't widen their own limit.** A limit *is* what its groups grant, so they never create, delete or re-grant a group, change collections, or reorder the homepage. The one exception is their own uploads, which go to their groups (at least one, all ticked to start with).
- **Nobody ends up in no group.** A viewer in no group sees the whole library, so people a limited person adds (by hand or by approving a request) join one of their groups, and the membership is written *before* the approval. They can never take anyone out of their last group.
- **Shared things need the whole share.** Removing someone from the portal, or deleting a video, needs every group involved to be inside the limit. Removing someone who holds roles is never theirs to do.
- **Everything else is filtered.** The Videos, Viewers, Access, Shares and Analytics tabs show only their groups' videos, people and links; Analytics leaves out bunny's 30-day library-wide figures. A request for anything outside answers "not found".
- **It fails closed.** A limit that can't be read gives no capabilities at all, and a limit whose groups have all been deleted reaches nothing. Watching the library as a viewer follows the same limit.

Limits are stored in `pvp:user_scope` and go with the person's last role.

**Coming from the old Admin / Manager roles.** Before v1.28.0 there were two fixed roles. The first time someone opens the Roles section after deploying, they become two ordinary, editable roles — **Admin** (every capability) and **Manager** (everything except `settings:manage` and `roles:manage`) — held by the same people. Nobody loses or gains anything, and until that conversion runs the old grants keep working exactly as before.

### Viewer groups

A group is a named set of viewers plus a set of grants: any number of collections and any number of individual videos. Managed from **Admin → Access → Viewer Groups**.

**The opt-in rule:** a viewer who belongs to **no group sees the whole library**, exactly as before this feature existed. Deploying groups changes nothing for anyone until you actually put someone in a group, and taking someone out of every group restores their full access. Groups only ever *narrow*, and only for people you deliberately place in one.

A viewer who is in one or more groups sees the union of those groups' grants — on the homepage, in search, in the collection filter, and on direct `/watch/video/<guid>` links (all four are gated; the watch page is the one that matters, since it's the only one reachable by guessing a URL).

Two consequences worth knowing:

- **A group with members but no grants shows them nothing.** That's a real state you can create, and the admin UI warns about it on the group card rather than silently ignoring it.
- **Share links are unaffected.** `/watch/<shareId>` carries its own per-recipient token, so you can still share one video with someone whose groups wouldn't otherwise show it to them. Groups gate the library; shares gate one video each.

Staff bypass groups entirely — they're curating the library, so they see all of it — unless their roles are limited to certain groups (see "Limiting someone to certain groups" above), in which case they see what those groups grant.

---

## Chapters and sermon notes

Recordings of a service run long, so each video can carry a **chapter list** and a block of **notes**, both set from the Videos tab in the admin panel.

**Chapters** are typed one per line — `24:15 Sermon` — accepting `M:SS`, `MM:SS` and `H:MM:SS`. They're sorted on save, so you don't have to type them in order, and **any line that can't be read is reported back** rather than silently dropped. Viewers get a clickable list under the player; clicking jumps straight there.

**Notes** are free text (passage, series, speaker — whatever is worth finding later). They render on the watch page and are **matched by search**, so "Philippians" finds the talk even when the title doesn't mention it. Note-matching runs over the list a viewer is already allowed to see, so search can never surface a video their groups or its publish window would otherwise hide.

Both are additive: a video with neither behaves exactly as it did before the feature existed, and clearing both removes the record entirely. If `player.js` fails to load, the chapter list degrades to plain text rather than offering buttons that do nothing.

**Search understands passages and word forms.** Searching "Philippians 2" finds a title or notes citing an overlapping passage in any spelling ("Phil 1:27-2:11", "Php 2:5"), and the watch page lists a video's passages as links that run that search. "baptism" also finds "baptised", "baptized" and "baptizing". The homepage has a collapsed **Browse by book** row: every book the viewer's library cites, in Bible order, one click to its videos. All of it runs over the list the viewer may already see.

**Link to a moment.** A *Copy link* button under the player copies the address with the current position (`?t=`), and opening such a link starts there — ahead of the viewer's own resume point, since they followed a link to that moment.

---

## Transcripts

**Transcribe** on a video's row sends it to bunny.net's Transcribe AI (about **$0.10 per minute** of video, shown beside the button; limited to 10 an hour per admin). Viewers then get the spoken text under the player: collapsed by default, each line clickable to jump there, with a search box, and a language picker when bunny produced more than one. **Library search matches what was said** in every language, over the same group- and schedule-filtered list as everything else.

Transcription is asynchronous and bunny has no webhook, so the finished result is collected afterwards — whenever an admin opens the Videos tab, and daily by a scheduled job if `CRON_SECRET` is set (see below). *Fetch captions* still does it on demand.

Tick **suggest chapters** when transcribing and bunny proposes chapters from what was said; **Suggest chapters** loads them into the chapter editor for review, and nothing is saved until you press Save.

### Scheduled transcript collection (opt-in)

- **Switch it on** by setting `CRON_SECRET` (16+ random characters). Vercel sends it to `/api/cron/transcripts` as `Authorization: Bearer …`; unset, blank or too short → the route answers 404.
- **Schedule** — `vercel.json`, **daily** at `0 6 * * *` UTC, because Vercel's Hobby plan refuses to deploy a cron that runs more often (and may run it up to an hour late). On Pro, change it to `*/15 * * * *`.
- **Bounded and safe to repeat** — each run collects at most 25 videos, gives up on a request still pending after 3 days, and holds a 5-minute Redis lock so an overlapping or doubled run does nothing.

---

## My List, ratings and comments

- **My List** — a **+ Save to my list** toggle on the watch page, and a "My list" row on the homepage. Only videos the viewer can still see are shown.
- **Ratings** — 👍 or 👎 beside the title; pressing your vote again clears it. Each viewer sees only their own vote; staff with `videos:manage` see the totals on the Videos tab. A vote and its totals are written in one Redis script, so they can't drift apart.
- **Comments** — a discussion under each video. Everyone who can watch the video can read and add comments; others see the author's **account name, never their email**. A comment appears at once; its author can delete it, and so can anyone holding `comments:manage`. Up to 1,000 characters, 500 per video, and 30 an hour per person. Comments are flat — no replies, editing or notifications.

Deleting a video removes its transcript and comments with it.

---

## Access requests

A signed-in user who isn't an approved viewer now sees a **Request access** form rather than a dead end — an optional note ("Deck crew, joined in March") plus a button. The request is stored in Redis and appears on **Admin → Access → Access Requests**, where anyone holding `viewers:manage` approves or denies it. The tab badge counts pending ones.

Approving does exactly what adding the email by hand on the Viewers tab does. Denying leaves them without access and never removes anyone who already has it. Re-asking while a request is pending is a no-op, so a refresh loop produces one row, not a queue.

The request grants nothing by itself: `lib/accessRequests.js` never writes to the approved-viewer set — only the capability-gated admin route does, which keeps exactly one place in the codebase able to widen access.

**You're told when one arrives.** Everyone who can actually approve it — owners and anyone holding `viewers:manage` — get an email (when `RESEND_API_KEY` is set) and a Web Push notification (when the VAPID keys are set) naming the requester and their note. Only a *genuinely new* request notifies: re-asking while one is pending is a no-op, so a viewer refreshing the page can't flood your inbox. The whole thing is best-effort and inert without keys — a mail outage can never turn someone's "please let me in" into an error page.

---

## Scheduled publish and expiry

Each video can carry an optional **publish time**, an optional **expiry time**, or both, set from a **Schedule** panel on its row in the Videos tab. Outside that window a viewer can't see the video in the library, in search results, in a collection filter, or by opening its direct `/watch/video/<guid>` link.

Staff always see it — with a badge on the row (*Not yet published* / *Scheduled · live* / *Weekly · on now* / *Weekly · off now* / *Expired*) so a deliberately hidden video never reads as a broken one.

- **Repeating weekly** — tick the days and a daily time range ("Sundays 09:00–13:00") and the video is visible only inside those slots, within its publish/expiry window. The rule keeps the timezone of the browser that set it.
- **Per-group windows** — give a group its own publish/expiry, so it can see a video earlier (or later) than everyone else. A viewer sees the video when the default window **or** a window of any group they're in is open. Group grants are still checked first, so a window never reaches someone outside them, and deleting a group removes its windows.
- **Choose groups at upload** — the upload form lists your groups, and ticked ones are granted the video as it's created, so a restricted group doesn't miss it.

Times are converted in the admin's browser, so a typed 09:00 means 09:00 where the admin is.

This is **additive**: a video with no schedule set behaves exactly as it always has. Setting an expiry that falls at or before the publish time is rejected rather than stored, since it would hide the video forever with no explanation.

---

## Optional email verification

Auth0 reports whether an account's email address has been verified. This portal can enforce that claim — but it is **off by default and should stay off unless you have added a mail provider to your Auth0 tenant**.

**Why the caution.** A tenant with no mail server never sends verification emails, so `email_verified` is `false` for every account that will ever exist, including yours. Enforcing it blindly locks out the entire user base. That very change was written once here and caught at the push step; the incident is on record.

So the feature is built to make that outcome impossible by accident:

- **Off by default.** Nothing changes until an admin turns it on in Settings.
- **Staff are never blocked**, whatever the setting says. That's the recovery path — you can always reach `/admin` and switch it back off.
- **`EMAIL_VERIFIED_BYPASS_EMAILS`** is a standing env-level escape hatch, mirroring `ADMIN_GEO_BYPASS_EMAILS`. Set it before enabling, since env changes need a redeploy.
- **It fails open.** Any error reading the setting admits the caller; an infrastructure hiccup can't become a portal-wide lockout.
- **A missing claim is not a failure.** Only an explicit `email_verified: false` blocks. A token that doesn't carry the field at all is allowed through.
- **You see the blast radius first.** The app passively records the claim it observes for each account that signs in — enforcing nothing — and the Settings panel reports how many viewers enabling it would block right now, by name. The API refuses to switch it on without an explicit confirmation.

Note the counts only cover accounts the portal has actually seen sign in since this was added; viewers who haven't been back aren't counted, so real impact can be larger.

**Scope:** enforcement covers the approved-viewer library surface (the homepage feed, collections, and direct video links). **Share links are deliberately exempt** — `/watch/<shareId>` is how you reach people outside the viewer list, who are the least likely to have a verified address, and gating it would break sharing outright the moment the toggle went on.

---

## Public links

An admin can mark a **single video** viewable without a login, from the Videos tab. It gets a link at `/watch/public/<id>` you can send to someone who has no account — "watch this, then come along on Sunday".

The design is deliberately narrow:

- **Off unless explicitly ticked.** A missing setting always means private; access never widens by omission.
- **Its own route, not a relaxed existing one.** The invite-only watch page is untouched, so there is exactly one file to audit when asking what a stranger can see — and the answer is one video. No search, no collection list, no video count, nothing hinting another video exists.
- **It fails closed.** If Redis is unreachable the page says "not available" rather than guessing. This is the opposite of everything else here (the rate limiter, groups, schedules all fail *open*) and it is deliberate: a public link being briefly down beats publishing the library during an outage.
- **Still time-bounded.** A public video honours its publish/expiry window — something scheduled for next Sunday doesn't leak early just because it's also public — and playback still uses a signed, time-limited token. "Public" means no login, never an unsigned or permanent URL.
- **No per-viewer anything.** No watermark, no resume position, no activity record — all of those are keyed by email, and there is no email.
- Marking a video public needs **admin** rights, not just video-management rights. Publishing to the open internet is a different decision from curating the library.

Refusals are deliberately identical whether the video is private, missing, or out of its window, so probing the route tells you nothing.

---

## Podcast feed

Each approved viewer gets a **personal podcast link** from the Activity page, which they can add to Apple Podcasts, Spotify, Overcast or anything else. New recordings then arrive automatically.

Podcast apps can't sign in — they fetch an RSS URL with no session — so the link carries a 256-bit random token that identifies the viewer. Importantly, **the token is only an identity claim**: every fetch re-applies the approved-viewer check, their group narrowing and the publish/expiry windows against live data. Removing someone from the approved list kills their feed on the next poll, with no separate revocation step. Viewers can rotate their own link if it leaks, and the link is revoked outright when they're removed.

The feed is marked `itunes:block`, so it never appears in Apple's public directory.

### Before this will actually play — two things to check at bunny.net

This is the part that could not be verified from the code, so check it before telling anyone the feed works:

1. **Which rendition exists.** Enclosures point at a direct CDN media file named by `PODCAST_MEDIA_FILE` (default `play_480p.mp4`). This app had never referenced direct media files before, so which renditions your library generates is unknown here. If your library exposes an audio-only rendition, set `PODCAST_MEDIA_FILE` to it — a podcast of 90-minute *video* files is a punishing download.
2. **Referrer-less requests must be allowed.** Bunny's hotlink protection is **referrer-based** — it's why a signed thumbnail URL 403s when pasted into an address bar while working fine in the app. A podcast app sends no `Referer`, so it lands on exactly that path. URL Token Authentication and referrer hotlink protection are independent toggles in Bunny; the feed needs the pull zone to accept a **valid-token request with no referrer**.

A recording that has an audio file (see *Setting up audio* below) is sent as MP3 from its own pull zone instead.

Until both are confirmed against the live library, treat feed playback as unproven. The feed itself is inert unless `BUNNY_CDN_HOSTNAME` is set — without it there would be no enclosures, and a podcast that never has episodes is worse than no podcast.

---

## Series, live events, the weekly email and staff tools

[FEATURES.md](FEATURES.md) lists what these do. What needs setting up, or care:

- **Weekly email** — needs `RESEND_API_KEY`, the portal's address (`AUTH0_BASE_URL` or `APP_BASE_URL`) and `CRON_SECRET` (16+ random characters). Until
  all are set, the checkbox is not offered. `/api/cron/daily` sends it on Friday and Saturday mornings (UTC,
  `vercel.json`); nobody gets two in a week, and the second run finishes what the first could not.
- **Required viewing and group-only events** go by viewer groups. Asking a group to watch a video does not
  give it access; the report marks videos a member cannot see.
- **Live events** — paste the stream's address from YouTube, Vimeo, Cloudflare Stream or bunny.net. Make the stream
  unlisted, or limit it to this portal's address at the service: the portal cannot make it private.
- **Backup** (owners) — *Download a backup* saves one JSON file of everything in Redis except transcripts, rate limits,
  push subscriptions and podcast links. It holds email addresses and private notes, so store it accordingly. *Restore*
  replaces every item the file mentions and leaves the rest, which also brings back people removed and share links
  revoked since. Keep the page open until it says it has finished.

## Setting up audio, offline saving, backups and the AI

- **Handouts** — create a Storage zone at bunny.net and set the two `BUNNY_STORAGE_*` values. Links and discussion
  questions work without it.
- **Listening and saving for offline** — turn them on in `/admin` → Tools → Listening. Without audio files they use the
  smallest video file, so the library needs **MP4 Fallback**. Saving also needs the browser to be allowed to read the
  file: in the pull zone's *Headers* settings, turn on CORS headers and add `mp4` and `mp3` to the list of extensions.
- **Audio files** — bunny makes none, so `.github/workflows/audio.yml` converts the library on GitHub every night, 20
  videos at a time:
  1. Connect a pull zone to the storage zone, turn on **token authentication**, and set `BUNNY_AUDIO_HOSTNAME` and
     `BUNNY_AUDIO_TOKEN_KEY`.
  2. In this repository's *Settings → Secrets and variables → Actions*, add the **variable** `PORTAL_URL` (this portal's
     address) and the **secrets** `CRON_SECRET`, `BUNNY_STORAGE_ZONE` and `BUNNY_STORAGE_KEY` (and `BUNNY_STORAGE_HOST`
     if the portal has one), with the same values as the portal.
  3. Run *Audio* from the Actions tab, or wait for the night. It uses GitHub Actions minutes. If the video
     library only allows certain countries, GitHub's machines have to be in one of them.
- **Weekly backup** — made by the daily job on the first day, other than Friday and Saturday, when the last is a week old;
  the newest eight are kept. `/admin` → Tools → Backup lists them, makes one now, and downloads one **decrypted**, which is
  the file *Restore* takes. They sit in the same bunny account as the videos, so download one somewhere else now and then.
- **Ask the library and summary drafts** — each question makes two requests to Anthropic and costs money. What is sent is
  the question, then short transcript passages from videos that person may watch; for a draft, the title and the whole
  transcript. No name or address is sent. A request one model declines is passed to another by Anthropic
  (`fallbacks`). Limits are per person and per day (`AI_DAILY_LIMIT`), and set a spending limit in the Anthropic console too.
  `lib/features/ai.js` uses plain `fetch`, not Anthropic's SDK, under this repo's no-new-dependencies rule.
- **Daily job** — `/api/cron/daily` sends event reminders every morning, the weekly email on Friday and Saturday, and makes
  the backup on other days. It needs `CRON_SECRET`.

## Setting up recordings, translations and linked portals

- **Recordings of events** — set the Cloudflare or Vimeo values above, then tick *Put the recording in the library by itself* on an
  event. Once it is over and the service has a file, bunny.net fetches it (it does not pass
  through the portal), and it is linked to the event and sent to those who signed up. The portal looks when someone opens
  the events page, when staff press *Look now*, and in the daily job. Turn on recording in Cloudflare's live input too.
- **New videos and translations** — use `ANTHROPIC_API_KEY`, and count towards `AI_DAILY_LIMIT`. The transcript and title
  are sent to Anthropic. A translation is sent in pieces of 100 lines, each counting once. Both need a transcript first.
- **Linking portals** — make one secret (`openssl rand -hex 32`), and set `PEER_SECRET` and `PEER_PORTALS` in each portal.
  *All portals* then appears in Tools for owners. It works only where the same person is an owner (`ADMIN_EMAILS`), and each portal decides that for
  itself. Copying a video needs `BUNNY_CDN_HOSTNAME` and **MP4 Fallback** in the portal it comes from, and a different
  bunny library in the one it goes to. Each address must match that portal's own `AUTH0_BASE_URL`.
- **Reading reminders and event messages** — sent by the daily job, by notification or email, so they need those set up.

## Setting up clips, voices, search by meaning and giving

- **Short clips and spoken translations** are made by a GitHub workflow (`.github/workflows/media.yml`, every four hours, or
  at once from the Actions tab), because the website's host stops work after a minute. They need file storage and its
  pull zone as for listening, and `CRON_SECRET`. In the repository's settings, under *Secrets and variables → Actions*, add
  the variable `PORTAL_URL` (this portal's address) and the secrets `CRON_SECRET`, `BUNNY_STORAGE_ZONE` and
  `BUNNY_STORAGE_KEY` (and `BUNNY_STORAGE_HOST` if yours has one); the audio workflow uses the same ones. Clips also need
  `BUNNY_CDN_HOSTNAME` and **MP4 Fallback** at bunny.net. Until `PORTAL_URL` is set the workflow does nothing, and with
  nothing waiting it stops in seconds.
- **The voice** is Google's. In Google Cloud, enable the *Cloud Text-to-Speech API*, make an API key limited to it, and add it as the
  GitHub secret `GOOGLE_TTS_KEY`. Google charges by the letter; Tools shows how many a translation has.
- **Search by meaning** — set `VOYAGE_API_KEY`, redeploy, then press *Prepare* in Tools. New transcripts follow in the daily job.
- **Giving** — start with a Stripe **test** key (`sk_test_…`). In Stripe, turn on the customer portal (*Settings → Billing →
  Customer portal*), which is where people change or stop a monthly gift, and receipts by email if you want them. A
  restricted key needs to write Customers, Checkout Sessions, Customer portal, Prices, Products and Subscriptions, and to read Charges. Set
  `STRIPE_SECRET_KEY`, redeploy, fill in Tools → Giving, and give once with Stripe's test card. Then swap in the live key.
  No webhook is needed: gifts are read from Stripe whenever someone looks.
- **Children** — an owner turns it on in Tools → Children, and staff mark the videos. It can be used a minute later.

## Security notes

- **Access is by email identity.** Role, approved-viewer, group, and share-recipient checks all compare `session.user.email`. Because of this, keep Auth0 **sign-ups disabled** so nobody can self-register as an approved/admin address. Role resolution lives in `lib/roles.js` — the single place that decides what a caller may do — and `lib/auth.js`'s `isAdmin()` is the `ADMIN_EMAILS` floor it builds on.
- **`ADMIN_EMAILS` always wins.** An email listed there is an owner holding every capability no matter what Redis says, and the Roles UI cannot give them roles or take anything away. That is the recovery path if the stored roles are ever emptied or mis-edited: fix the env var in Vercel and you are back in. The API also refuses any change that would leave nobody able to manage roles.
- **`/admin` is gated server-side** via `getServerSideProps` (redirects anyone who holds no capability), and every `/api/admin/*` route independently checks its own **capability** and returns `403`. Hiding a tab is presentation only — the route behind it enforces the same rule again.
- **Playback is always tokenized** — signed, time-limited embed URLs generated per request; no permanent public URL is used or exposed.
- **Share-link mismatches don't reveal** the intended recipient's email — the bundle page and the playback-tracking endpoint use the exact same generic mismatch message.
- **The proxy signs people in; it decides nothing.** Next 16 needs Auth0 v4, which serves its routes (`/api/auth/login`, `/logout`, `/callback`, `/auth/profile`) from `proxy.js` and refreshes rolling sessions there. That is all `proxy.js` does. The bundle page, the share-tracking API and every other page and route still carry their own `getSession` + access check via `getServerSideProps` / handler code, so nothing depends on a request passing through the proxy. Still no App Router.
- **The portal refuses to be framed.** `next.config.js` sends `X-Frame-Options: DENY` and CSP `frame-ancestors 'none'` on every response, plus `X-Content-Type-Options: nosniff`, a `Referrer-Policy` and a `Permissions-Policy`. `/admin` has one-click destructive actions, so being embeddable by any origin was a click-jacking route. This is a `headers()` block, **not** middleware — the "no middleware, by design" rule above still holds. The policy is deliberately only `frame-ancestors`, not a full script CSP: the pre-paint theme script in `pages/_document.js` and Next's own bootstrap are inline and would need nonces. `Referrer-Policy` is `strict-origin-when-cross-origin` rather than `no-referrer` on purpose — the thumbnail hotlink protection below depends on the `Referer` being sent.
- **Thumbnails** are served from the CDN and, when a token key is present, are **signed** so they keep working with "Block Direct URL File Access" enabled. Requests from the app carry the site's `Referer`, so hotlink protection still blocks direct/off-site access.
- **Optional email verification is opt-in and cannot self-lock.** Off by default, staff unconditionally exempt, env bypass list, fails open, and an absent claim admits — see "Optional email verification" above. Never write a bare `email_verified` check anywhere; go through `lib/verification.js`.
- **Public videos are opt-in, admin-only, and fail closed.** A missing flag means private; a Redis error means private. Only `lib/publicWatch.js` decides anonymous access — see "Public links" above.
- **A podcast feed token grants nothing on its own.** It identifies a viewer; the approved-viewer, group and schedule checks all re-run on every fetch against live data.
- **Access requests can't self-approve.** The viewer-facing endpoint only records a request; the approved-viewer set is written in exactly one capability-gated place.
- **Groups narrow, they never widen.** Group gating runs *after* the approved-viewer check, so it can only reduce what an already-approved viewer sees. A viewer in no group is unrestricted, and if Redis is unavailable group resolution degrades to unrestricted rather than blanking the library — the same fail-open posture as the rate limiter, and for the same availability reason.
- **Rate limiting** guards the video list, upload, and share-creation endpoints, with tighter limits on transcription (10 an hour, since it costs money) and comments (30 an hour per person). All limiters fail open if the backend is unavailable; the capability and viewer checks in front of them are the access control.
- **Idle sign-out** logs users out after 30 minutes of inactivity.
- **Geo location whitelist is optional and off by default.** When an admin turns it on, it's an additional gate on top of email identity, not a replacement for it — and admins are gated by their *own* separate whitelist/toggle (`ADMIN_GEO_WHITELIST`), not an automatic bypass. See "Geo location whitelist" above for the lockout-recovery path.
- Direct bunny.net CDN file URLs (`*.b-cdn.net/.../playlist.m3u8`, `play_720p.mp4`) are used only for the podcast feed and for listening or saving offline, always signed and short-lived, and the last two only if staff turn them on; if you want them fully locked down, enable **Block Direct URL File Access** on the library's Security tab.

---

## Common issues

- **Thumbnails show as a title list** — `BUNNY_CDN_HOSTNAME` isn't set (or the deploy hasn't picked it up). The grid only appears once the API returns thumbnail URLs.
- **Thumbnails 403 directly but load in the app** — expected: that's referrer-based hotlink protection. The app works; direct/off-site access is blocked.
- **Resume doesn't work** — the Bunny embed must expose the player.js protocol; playback still works either way. Check the browser console/network for `/api/progress` calls.
- **`npm install` fails on deploy** — usually an `ERESOLVE` peer-dependency mismatch between `next` and `@auth0/nextjs-auth0`, or a stray `package-lock.json`/`yarn.lock` committed alongside `package.json`.
- **"issuerBaseURL must be a valid uri"** — `AUTH0_ISSUER_BASE_URL` is missing `https://`, has a trailing slash, or has stray whitespace.
- **"Missing state cookie" on callback** — login was started from a different URL than `AUTH0_BASE_URL` (e.g. an old preview link). Always start from the exact production URL.
- **Upload fails with HTTP 401** — a stray newline/space in `BUNNY_API_KEY`/`BUNNY_LIBRARY_ID` corrupts the TUS signature (the app trims them; re-paste cleanly in Vercel if it recurs).

---

## Scaling notes (Redis/Upstash)

A homepage visit costs a small, fixed number of Redis commands (viewer check, homepage count, video order, last-seen, plus collections/progress reads). At ~1,000 visits/day this stays well under typical free-tier limits. Watch history and the audit log add bounded writes. If traffic grows into the 10,000+ daily-visit range, move the rarely-changing settings (viewer list, count, order, palette) to Vercel Edge Config to cut Redis load, leaving Redis for the TTL-based share links and per-viewer progress.
