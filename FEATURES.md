# Marine Video Portal — Features

Current as of **v1.31.0**. Grouped by area; items marked _(admin)_ live in the `/admin` panel.

## Authentication & access control
- Login required for every page via Auth0.
- **Custom roles** — build roles out of nine capabilities (videos, shares, viewers, groups, comments, analytics, activity log, settings, roles), name them what you like, and give people any number; they can do everything their roles allow between them. Anyone holding at least one capability is **staff**; everyone else is a viewer. Changed live from the admin Access tab, no redeploy. `ADMIN_EMAILS` are **owners** who always hold everything.
- **`ADMIN_EMAILS` is an always-wins floor** — those addresses are admins regardless of what's stored in Redis and can't be demoted from the UI, so a mis-edit can always be undone from Vercel. The API also refuses any change that would leave the portal with zero admins.
- **Approved viewers** are managed live by anyone holding `viewers:manage`, no redeploy needed.
- **Viewer groups** — grant a named set of viewers access to specific collections and videos. Deleting a collection clears it from every group that granted it, so a scope never names something that no longer exists. Opt-in by design: a viewer in no group still sees the whole library, so enabling groups takes nothing away from anyone until you deliberately place them in one. **Only approved viewers can be put in a group**: an address with no account is refused and named back to you, along with anything that is not a valid address, rather than being silently written. A membership for somebody who does not exist is a row nothing reads and nothing cleans — and one that quietly becomes real the day that address is approved.
- **Access requests** — a signed-in user who isn't approved sees a "Request access" form instead of a dead end, with an optional note saying who they are. Anyone holding `viewers:manage` approves or denies from the Access tab; approving adds them to the approved viewers exactly as adding them by hand does. Re-asking while a request is pending is a no-op, and the request itself grants nothing.
- **Optional email verification** _(off by default)_ — enforcement of Auth0's `email_verified` claim, toggled from the Settings tab. **Staff are never blocked by it**, there's an `EMAIL_VERIFIED_BYPASS_EMAILS` escape hatch, it fails open on infrastructure errors, and an account whose token simply doesn't carry the claim is allowed through. Before you can turn it on, the panel shows exactly how many viewers it would block and names them — this Auth0 tenant has no mail server, so for most accounts the claim is permanently `false`.
- Logged-in users who aren't approved see a clear "not approved" message instead of any video data.
- **Server-side admin gate** — `/admin` checks the session and capabilities in `getServerSideProps` and redirects anyone who holds none before any admin UI is sent, and shows each person only the tabs their capabilities open; every `/api/admin/*` route also independently checks its own **capability** and returns `403`.
- **Capability-based route gating** — routes name a capability (`videos:manage`, `settings:manage`, …) rather than a role, so a role is just a set of capabilities. The catalog is `lib/capabilities.js`, and a capability no route enforces can't be added. Unknown capability names fail closed.
- Centralized role logic in one shared module (`lib/roles.js`), built on the `ADMIN_EMAILS` check in `lib/auth.js`.
- **Auto sign-out after 30 minutes of inactivity** (protects a portal left open on a shared machine).
- **API rate limiting** (sliding window) on the video list, upload, and share-creation endpoints; fails open so an infrastructure hiccup never blocks real users.
- Auth0 sign-ups can be disabled tenant-wide so strangers can't self-register. (Access is by email identity, so this is the primary guard against self-registering as an approved/admin address.)

## Homepage & viewer experience
- **Modern dark design** — glassmorphism, gradient accents, Inter typography.
- **Adjustable portal name** _(admin)_ — set the portal's name from Settings; it flows to the page header, the browser tab, the installed app's name, push notification titles and share emails. Blank resets to the default. Served by the public palette endpoint so the login page is already branded before sign-in, and the PWA manifest is generated rather than static so an installed app picks up a rename.
- **Adjustable app icon** _(admin, Settings → Appearance)_ — choose any image and it becomes the home-screen icon for new installs, the iOS icon and the podcast cover, with no redeploy. It is cropped to a square from the centre and resized in the browser; the server re-checks every size is a PNG of exactly that size before storing it — never an SVG, which could carry script. **Reset to default** brings the built-in icon back. Installed apps pick it up when their browser next re-checks the manifest. Push notifications show it too; the notification badge (drawn by Android as a one-colour silhouette) and the browser-tab icon stay built-in, and a custom icon is offered to Android as a plain icon rather than a "maskable" one, since an arbitrary image has no guaranteed safe zone.
- **Admin-adjustable color palette** _(admin)_ — 7 presets plus custom hex colors, applied to **all** visitors; cached client-side with a no-flash pre-paint script so returning visitors never see a color flicker.
- **Video thumbnails** — the homepage upgrades to a responsive **thumbnail grid** (16:9 cards with a play overlay) when thumbnails are configured, and falls back to a clean title list otherwise. The admin library shows thumbnails too. Thumbnail URLs are **CDN token-signed** so they work with "Block Direct URL File Access" enabled.
- **Search** — viewers can search the whole library (debounced): titles, notes and transcripts in every language, by passage and by word form (see the search, Transcript and notes entries below).
- **Collections / categories** — filter the homepage by collection via chips.
- **Resume playback & Continue-watching** — videos remember where each viewer left off (via player.js); the homepage shows a Continue-watching strip with progress bars. Degrades gracefully if the player protocol is unavailable.
- **Watch history ("Activity" page)** — a viewer can see their own full watch history (title, furthest position, last-watched time), reusing the same progress data behind Continue-watching — no new tracking added. Admins get an extra lookup dropdown to view any approved viewer's history by email.
- **Admin-adjustable video count** _(admin)_ — hard cap enforced in code (bunny.net's API doesn't honor it as a strict limit).
- **Chapters** _(admin)_ — a timestamped chapter list per video (`24:15 Sermon`), shown under the player as clickable jump links. Accepts `M:SS`/`MM:SS`/`H:MM:SS`, sorts on save so they needn't be typed in order, and reports any line it couldn't read instead of dropping it. Degrades to plain text if the player library doesn't load.
- **Sermon notes** _(admin)_ — free text per video (passage, series, speaker), shown on the watch page and **matched by search**, so a talk is findable by its content and not just its title. Searching notes never surfaces a video the viewer's groups or its publish window would hide.
- **My list** _(viewers)_ — save a video to come back to. A toggle beside the title on the watch page, and a "My list" row at the top of the library, newest saved first. Distinct from continue-watching and shown above it: this is what you **chose**, that is what you happened to **start**, so a saved video you never opened appears here and nowhere else. Saving is gated exactly like watching — including the verified-email check — so you cannot save a video you may not see, and one that later leaves your access simply stops matching rather than sitting in the row unopenable. Capped at 200, refused politely at the cap rather than dropping the oldest silently.
- **Search finds other forms of a word** _(viewers)_ — "baptism" finds "baptised", "baptized" and "baptizing"; "forgiving" finds "forgiveness". Every word of a multi-word search must appear somewhere in the title or notes, in any order. It only ever **adds** matches, runs over the same group- and schedule-filtered list as the rest of search, and is deliberately cautious: endings that are also ordinary letters ("-er", "-en") are left alone so "Peter" never finds "pet", and words match whole. A search that is a Bible passage is answered by the passage alone. Transcripts stay plain-text search — stemming tens of kilobytes per video on every search is a cost the search box cannot carry.
- **Search by passage** _(viewers)_ — searching for a Bible passage finds every video whose title or notes cite an **overlapping** passage, however it was written: "Philippians 2" finds a talk noted as "Phil 1:27–2:11", and "Philippians" finds a title reading "Php 4:4". Book names, common abbreviations, numbered books ("1 Cor", "First John", "II Tim"), cross-chapter ranges and verse lists are read, and it only ever **adds** matches — it runs over the same group- and schedule-filtered list as the rest of search. Under the notes on the watch page, the passages a video cites appear as links that open the library searched for that passage. **Browse by book** on the homepage (collapsed by default) lists every book the viewer's library cites, with how many videos cite it, in Bible order; clicking one searches that book. It is counted after the same group and schedule filters as the list — a count is itself information, so a video a viewer may not see never adds to one. Cautious about inventing references: a book name needs a chapter number and a capital letter, the chapter must exist in that book, and an abbreviation typed on its own ("phil") is not read as a book.
- **Link to a moment** _(viewers)_ — a *Copy link at 24:15* button under the player copies the page address with the current position on it, and opening a link with `?t=` starts there. An explicit timestamp **beats the saved resume position**: the viewer followed a link to a point, and sending them where they last stopped would quietly ignore what they clicked. A value that is not a timestamp is ignored rather than read as 0:00, so a mangled link leaves resume alone instead of restarting the video. Reads plain seconds, `1:30`, `1:02:03` and `1h2m3s`.
- **Rate a video** _(viewers)_ — 👍 or 👎 beside the title on the watch page; pressing the vote you already hold clears it, which is the only way to take one back. **A viewer sees their own vote and nobody else's** — the totals go to staff, as a chip on the admin Videos tab, never to viewers. In a library watched by a few dozen people a visible "2 down" on someone's teaching is a social problem the product does not need, and at that size a public counter is close to attributable anyway. The vote lives under the viewer's own key (`pvp:ratings:{email}`), so the admin *Clean up stale data* sweep removes it with their progress and saved list once they are removed; the totals are plain integers holding no address at all, and **the vote and its total are written together in one Redis step**, so they cannot disagree. The same cleanup then rebuilds every total from the votes that remain, so a removed viewer's votes leave the totals too, and totals written before the one-step write are corrected. Rating is gated exactly like watching, verified-email check included, and answers 404 rather than 403, so it cannot be used to find out which ids exist.
- **Comments** _(viewers, watch page)_ — a discussion under each video. Anyone who can watch the video can read its comments and add one (up to 1,000 characters); a comment appears at once. **Other viewers see the author's account name, never their email** — the profile name, or the part of the email before the @ when the profile has none or the name is itself an email address. An author can delete their own comment at any time; anyone holding `comments:manage` can remove anyone's from the same place, and that removal is in the Activity log. Staff holding `viewers:manage` also see each author's email, so an abusive comment can be traced to an account. Comments obey group grants, the publish window, region and email verification exactly as watching does, are limited to 30 an hour per person, capped at 500 per video, removed with the video, and shown as plain text — nothing typed becomes markup or a link.
- **Transcript** _(admin → viewers)_ — bunny.net transcribes the audio and viewers get the spoken text under the player, collapsed by default. Every line carries the timestamp it was said at and clicking one seeks there — a chapter at the resolution of a sentence. A search box inside the panel filters to matching lines, and the **library search matches what was said**, joining title and note matching after the same group and schedule filters, so it can never surface a video a viewer may not see. **Transcribing costs money** (bunny bills about $0.10 per minute of video), so the price is printed on the admin control. bunny's transcription is asynchronous, but it is **one click, not two**: queueing records the video, and both the admin Videos tab and a **scheduled job** collect whatever bunny has finished since, so a transcript no longer waits for an admin to come back; *Fetch captions* is still there for anyone who wants it now. The job is inert until `CRON_SECRET` is set (see Configuration); it runs daily, which every Vercel plan allows, and can run every 15 minutes on Pro. Before this, forgetting the second click left a video that had really been transcribed and paid for, with no transcript and nothing saying why. A video that was never transcribed shows no panel at all. **Every language bunny produced is kept**, with a picker in the panel when there is more than one — translation is billed per language, so ingesting only one would mean paying for tracks nobody could read, and asking for a language the video does not have says so rather than quietly showing another. **Search reads every language too**: searching in Spanish finds the sermon whose Spanish translation says it. Translations are searched inside Redis, which hands back only the matching video ids, so a library of many-language sermons does not make every search load every translation.
- **Suggested chapters** _(admin)_ — optionally the same transcription job asks bunny to propose chapters (a tick-box on the transcribe control, off by default, no extra charge). The proposal is only ever a proposal: *Suggest chapters* loads it **into the chapters box** to edit and save, and replacing text already there asks first. Nothing on the transcription path writes to the stored chapter list — the AI proposes, a person accepts, through the same save a hand-typed list goes through. Suggestions that cannot be read, and anything past the 100-chapter limit, are reported rather than quietly dropped.
- **Public links** _(admin only)_ — mark a single video viewable without a login and send the link to someone who has no account. Off unless explicitly ticked, served by its own route that exposes nothing but that one video, still bound by the publish/expiry window and a signed time-limited token, and it fails *closed* if Redis is unreachable rather than guessing.
- **Personal podcast feed** — each approved viewer gets their own podcast link from the Activity page for Apple Podcasts, Spotify or any other app. The token identifies them; approval, groups and publish windows are all re-checked on every fetch, so removing a viewer ends their feed on the next poll. Viewers can rotate their own link, and it's marked so it never shows up in Apple's directory. Requires two bunny.net settings to be confirmed before playback works — see the README. **Each episode shows its own thumbnail** as artwork (a custom one when set on bunny.net), from a stable address on this portal that is re-checked like the feed on every fetch — so art disappears with access, and apps are never handed an expiring bunny.net link to cache. Thumbnails are 16:9 while podcast apps expect square art, so some apps crop them.
- **Scheduled publish/expiry** _(admin)_ — an optional publish time and/or expiry time per video. Outside the window a viewer can't see it in the library, in search, in a collection, or by opening its direct link; staff always can, with a badge on the row so "scheduled" never reads as "broken". Additive: a video with no schedule is unaffected. Edited as a draft and saved with one button; times are typed and shown in the admin's own time zone (before 2026-09-24 the fields sent the typed text, which the server read in its own zone — UTC on Vercel — so a saved time could jump by the admin's offset).
- **Repeating windows** _(admin, Schedule → "Only at set times each week")_ — pick days and a time range ("Sundays 09:00–13:00", or Wednesday and Sunday evenings) and viewers see the video only inside those slots, still within its dates. Times are read in the time zone the rule was saved in (shown beside the times), so summer time does not move the slot; an end before the start runs past midnight. It applies everywhere the window does — library, search, the book index, watch page, transcripts, My List, ratings, the podcast feed and the public page — and the Schedule row shows "Weekly · on now" or "Weekly · off now". Staff still see the video at any time. It stops new visits; a player already open keeps going until its signed link runs out. One weekly rule per video, the same hours on each chosen day; no monthly or "first Sunday" rule.
- **Per-group publish windows** _(admin, Schedule)_ — besides the video's own window, give a group its **own** window: youth leaders see Sunday's talk from Wednesday, or a class keeps a video a month after it expires for everyone else. Group windows only ever **add** time — a member sees the video during their group's window OR the default one — so they cannot hide a video from a group (a group's own video list does that), and a video outside a viewer's group grants stays out of reach whatever the window says. The weekly repeat does not limit them, so leaders can preview outside service hours. Deleting a group removes its windows. The editor lists groups for an admin with groups:manage; anyone else can still edit the dates, and the group windows they cannot see are kept as they were.
- **Custom ordering** _(admin)_ — drag-to-reorder; newly uploaded videos float to the top (newest first) until placed.
- **Pagination** — 10 per page with Previous/Next.
- Autoplay disabled on all embedded players.
- **Picture-in-Picture** — the embed player's own PiP control is enabled on every watch page (video-watch, share-link, and bundle-member pages), so a viewer can pop the video into a floating window and keep it playing while using other tabs/apps.

## Video playback & security
- Every play uses a **signed, time-limited bunny.net embed token**, generated fresh per request — never a permanent or public URL.
- Direct bunny.net CDN file URLs are never used or exposed by the app.
- Thumbnail requests carry the site's `Referer`, so hotlink protection blocks direct/off-site access while the app still works.
- **Watermark overlay** — playback can show the viewer's own email as a faint, tiled overlay on the player, a deterrent against screen-recording/redistribution. Layered control: an **exemption** (per-viewer) always wins; below that, a **per-share** setting beats a **per-video** setting, which beats a **global default** _(admin, Settings tab)_. Purely visual — never blocks playback, and it's simply absent wherever nothing applies.
- **Geo location whitelist** — restricts video access by country, detected from Vercel's edge network (no external API, no middleware). Two independent lists: `GEO_WHITELIST` for viewers, `ADMIN_GEO_WHITELIST` for admins — each has its own live on/off toggle _(admin, Settings tab)_, both **off by default**. The country lists themselves are env-configured (deploy-time) and shown read-only in the panel. `ADMIN_GEO_BYPASS_EMAILS` lets specific admins skip the admin check entirely regardless of country — a standing safety net an admin arms before traveling, since env var changes need a redeploy to take effect. A country that can't be determined (local dev, non-Vercel hosts) is never blocked.

## Video management _(admin)_
- **Upload directly from the browser to bunny.net** — TUS resumable upload with a progress bar, **drag-and-drop**, and **cancel/retry** for in-progress uploads (a cancelled upload cleans up its half-created video). The Bunny API key never reaches the client.
- **Choose who can see a video as you upload it** — the upload form lists your groups, and ticking any of them grants the new video to those groups at the moment it is created. Before this, a new video was live for everyone *except* the people in a restricted group it was meant for, until someone remembered to tick it in on the Access tab. Nothing is ticked by default, and there is deliberately **no stored "default group"**: a default would grant access on every upload long after anyone remembered choosing it. Granting a group is a `groups:manage` act wherever it happens, so the picker only appears for someone who holds it. A group that no longer exists is refused before the video is created (no orphan upload), and a grant that fails after creation does not stop the upload — the form names the groups that still need ticking. Deleting a video — including cancelling an upload — now also clears it from every group that granted it.
- **Encoding status** — per-video "Processing %" / "Failed" badges, auto-refreshing while anything is encoding.
- **Rename** videos inline.
- **Delete** videos — removes them from bunny.net and forgets what this portal stored about them (saved order, chapters and notes, public flag, rating totals, transcript in every language, comments, group grants), singly or in bulk, so a recycled bunny.net id never inherits another video's data.
- **Drag-to-reorder** the library.
- **Search/filter** the library.
- **Collections** — create/delete collections and assign each video to one.
- **Bulk operations** — select multiple videos to **delete** or **assign to a collection** at once, mirroring the bulk-share UX, with per-item success/failure reporting.

## Private share links (per-recipient sharing) _(admin)_
- **Private list** — a persistent, editable per-video access list (YouTube/Drive-style "share with specific people"), layered on the same share records as Create Link/Bulk Share rather than a separate system. Every share the list creates is tagged as its own, so the list only ever knows about and acts on tokens it created itself — a separate Create Link/Bulk Share to the same video/email is invisible to it. Adding emails only creates a share (and, unless the on-by-default **"Notify new people by email"** checkbox is unchecked, sends the notification) for the ones not already active *on that list*; emails already listed are left untouched — no duplicate share, no re-sent email. Removing an email revokes only the list's own share for that video, immediately — any other active share to that video/email (from another flow) is unaffected, and other videos' lists are untouched too; re-adding that email later is a fresh invite. A viewer-**tag** picker ("Add viewers tagged…") adds everyone carrying a given tag to the list in one click, same as Bulk Share.
- **Create link** — generate a private link for any video, targeting **any number of recipient emails at once** (comma/space/newline-separated), each getting their own **independently revocable** link. A viewer-**tag** picker adds everyone carrying a given tag to the recipient list in one click.
- **Bulk share** — select any number of videos and any number of recipients at once; every (video, recipient) pair gets its own **independently revocable** link. Each recipient is emailed **once**, listing only their own links, never anyone else's. A **"Share collection…"** picker checks every video in a chosen collection into the picklist in one click; a viewer-**tag** picker does the same for the recipient list. Both only pre-populate the existing picklists — link creation runs exactly the same either way.
- **Forced login** — opening a link requires an Auth0 login and only plays if the logged-in email matches the one specified.
- Wrong-account attempts show a generic mismatch message — **the intended recipient's email is never revealed**.
- **Adjustable expiry** per link (default 72 hours, capped at 720 / 30 days).
- **Extend** — push a link's expiry out in place (same link, no re-share, no re-notification), singly or in bulk across selected links. Works even on a link that's lapsed but wasn't revoked (extends from now); a revoked link can't be resurrected this way. Extending a bundled link also extends its bundle's expiry.
- **Bundles ("same email, same place")** — once a recipient has 2+ active links (from one action or accumulated over several), they're grouped into one **bundle**: a single listing page gated by the same login + email-match check, showing everything currently shared with them. The bundle is a pure grouping of link IDs — never a cached copy of a link's title or status — so revoking, expiring, or extending one member is reflected on the bundle page instantly. A recipient's first-ever link still gets a simple email; every notification after that is one consolidated bundle email instead of a new standalone one. Links shared before bundling existed are swept into a recipient's first bundle automatically.
- **Email delivery** _(opt-in)_ — the share form emails links straight to recipients via [Resend](https://resend.com) (single-link or the consolidated bundle email, as applicable), so the admin no longer has to copy-and-send by hand. Best-effort: a mail failure never blocks link creation.
- **Resend** — each active link has a "Resend email" button that re-delivers its current notification (single link or bundle) to the original recipient; also available in **bulk** across selected links, rate-limited like link creation.
- **Inert until configured** — email-related buttons/checkboxes stay hidden unless `RESEND_API_KEY` is set; without it, sharing works exactly as before (copy the link manually).
- **View tracking** — each active link records a **view count and last-viewed time**, updated on every page load (not just the first).
- **Real playback tracking** — the Bunny embed's player.js events report **plays**, **furthest % watched**, and **completion** back to the link, so you can tell who actually watched versus who just opened the page.
- **Active link visibility** — every live link with recipient, **creation date**, exact expiry, view/playback stats, and whether it's **part of a bundle** or came in **via Private list**.
- **Persistent bundle-link button** — any share row that's part of a bundle shows a durable "Copy bundle link" button, not just a one-time link surfaced in the bulk-share success toast.
- **Revocation is soft by default** — revoking a link sets it aside (same shareId/token) rather than deleting it outright, one click or in **bulk** across selected links.
- **Un-revoke** — restore a revoked link in place, singly or in bulk, with no new link and no re-notification needed.
- **Delete permanently** — a separate, deliberate action (singly or in bulk) that actually removes a link's record for good. Only allowed on a link that's already revoked, so it's always a second step, never a shortcut around revoke on a link that's still live.
- Expired/revoked links show a clean "expired or doesn't exist" message.

## People & oversight _(admin)_
- **Approved viewer management** — add/remove emails, with **bulk add** (paste comma/space/newline-separated lists; validated + deduped). Removing someone also deletes their watch history, saved list, votes (taken back out of the totals) and comments, before their access goes, so a failure leaves them listed to retry; staff keep theirs.
- **Viewer tags** — label approved viewers (e.g. "Team A") from the Viewers tab; Bulk Share can add everyone carrying a given tag to the recipient list in one click instead of pasting emails. Tags are capped at 20 per viewer / 40 characters each and are cleaned up when a viewer is removed.
- **Viewer last-seen** — each viewer's most recent activity time.
- **Role management** _(`roles:manage`)_ — create, edit and delete roles with a checkbox per capability, and choose which roles each person holds, from the Access tab. `ADMIN_EMAILS` owners show as locked. **No escalation:** you can only create, edit, give or take away roles within the capabilities you hold yourself — the rest are greyed out, and the server refuses them anyway. Giving a role also approves that person as a viewer, which is why giving one to someone not yet approved needs `viewers:manage` too. The API refuses any change that would leave nobody able to manage roles. The old fixed **Admin** and **Manager** roles become two ordinary, editable roles held by the same people the first time the Roles section is opened, and keep working until then.
- **Staff limited to certain groups** _(`roles:manage`)_ — tick **Limit to certain groups** when choosing someone's roles and their capabilities reach only those groups' people and videos. They lose settings, roles and the activity log; can't create or re-grant groups, edit collections or reorder the homepage; add new people only into one of their groups; never take anyone out of their last group; and remove a person or delete a video only when every group involved is theirs. Their uploads go to their groups. Filtered everywhere, answers "not found" outside, and fails closed.
- **Group membership needs `viewers:manage`** — `groups:manage` alone runs the group itself (name, what it grants, delete) and shows each group's member count; seeing or changing who is in it is about people, so it also needs `viewers:manage`.
- **Access-request notifications** — when someone asks for access, everyone who can approve it (owners and anyone holding `viewers:manage`) gets an email and a push notification naming the requester and their note. Only a genuinely new request notifies, so a refresh loop can't flood anyone; best-effort throughout, and inert unless email or push is configured.
- **Group management** — create a group, add or remove members, and tick the collections and individual videos it grants. A group with members but no grants would show them nothing, so the group card warns about it instead of failing silently. Removing a viewer also drops their group memberships.
- **Activity / audit log** — the most recent admin actions (viewer add/remove, share create/revoke, video rename/delete, collection create/delete, settings, palette), each with actor and time. Logging is best-effort so it never breaks the underlying action.
- **Analytics dashboard** — total views, 30-day views, watch time, video count, a 30-day views bar chart, and a most-watched list (from bunny.net video stats + the statistics API).
- **Per-video analytics** — rolls up each video's existing share data: shares created, unique recipients, views, started, completed and completion rate, and average furthest progress. Reads only fields already tracked per share — adds no new tracking. Shown both as a collapsible panel per video (Videos tab) and as one combined list, sorted by shares, in the Analytics tab.
- **Content-protection panel** — explains the tokenized-playback model and the bunny.net "Block Direct URL File Access" setting.
- **Maintenance / stale-data cleanup** _(admin, Settings tab)_ — one-click sweep that removes share **bundles** whose links have all expired or been revoked, stale `active_shares` references, and orphaned watch-history records left behind by removed viewers. Reports how many of each were removed; a no-op run says so.

## Admin panel structure _(admin)_
- **Tabbed layout** — Videos, Viewers, Access, Shares, Settings, Activity, Analytics — so admins jump straight to a section instead of one long scroll. Live count badges on Viewers/Access/Shares.
- **Tabs follow capabilities** — each tab, and each section of the Access tab, shows only for someone whose capabilities open it, and the page never asks for data it would be refused. Hiding is presentation only — each route re-checks its capability server-side.
- All admin API routes return `403` to callers without the required capability rather than exposing any data.

## Installable app (PWA)
- **Installable on desktop and mobile** — Windows, Mac, Android, and iOS can install the portal as a standalone app (web manifest + app icon + service worker). No separate build or app store; it runs off the same Vercel deployment.
- **Login works unchanged** — the installed app is the same site, so Auth0 sign-in behaves exactly as in the browser.
- **Full admin in the installed app** — admin accounts see the Admin button and can manage everything from the installed (standalone) app, exactly as in a normal browser tab. (Admin access is still gated server-side, so nothing sensitive is exposed to non-admins either way.)
- Ships PNG app icons (192/512, maskable, plus a 180px Apple touch icon) so home-screen/taskbar icons render cleanly on every platform including iOS. The mark is a generic play triangle rather than themed artwork, since the portal name is adjustable; the Apple touch icon is full-bleed because iOS applies its own rounding.
- **Manifest is generated, not static** — the installed app's name follows the admin-set portal name instead of being fixed at build time.
- The service worker caches only public static assets (app icons + manifest) — never API responses, authed pages, or video — so nothing private or stale is ever served.

## Push notifications
- **New-video announcements** — approved viewers who opt in with a **"Notify me"** button get a Web Push notification when a newly uploaded video finishes encoding. Each video is announced **exactly once** (an atomic Redis `SADD` guard), and only recently uploaded videos are announced, so enabling the feature never back-blasts the existing library.
- **Manual broadcasts** _(admin)_ — send a custom push message to everyone from the Settings tab.
- **Targeted & self-cleaning** — sends reach only **currently-approved** viewers and admins (a removed viewer stops receiving them even if their device subscription lingers); dead subscriptions (HTTP 404/410 from the push service) are pruned automatically.
- **Viewer-controlled** — the button toggles notifications on/off per device; unsubscribing is always allowed. Clicking a notification opens the relevant video.
- **Inert until configured** — the whole feature (button, broadcast form, sends) stays hidden and silent unless `NEXT_PUBLIC_VAPID_PUBLIC_KEY` + `VAPID_PRIVATE_KEY` are set, so it never breaks a deployment that doesn't use it.

## Platform, quality & observability
- Hosted on Vercel; dependencies install automatically during deploy (no local Node/npm required to ship).
- Settings, viewers, order, collections, share records, watch history, My List, ratings, comments, transcripts, chapters, notes, schedules, roles, groups, push subscriptions, and the audit log are stored in Upstash Redis (via Vercel Storage), editable live from `/admin` without redeploying. All keys are namespaced with a `pvp:` prefix.
- **Opt-in Sentry error monitoring** — `instrumentation.js` / `instrumentation-client.js` with server/edge configs; inert until `SENTRY_DSN` / `NEXT_PUBLIC_SENTRY_DSN` are set.
- **Opt-in Query Monitor / performance panel** — a floating widget (bottom-right, every page, logged-in users) showing Redis query count & timing, outbound bunny.net API count & timing, per-instance memory/uptime, and render time, in the spirit of WordPress's Query Monitor plugin. Off by default; toggled by the single `QUERY_MONITOR_ENABLED` env var _(admin, Settings tab shows current on/off state)_, with no rebuild needed. Counts are attributed per view — including the admin panel's tabs, which aren't route changes — alongside a cumulative since-page-load total, so the drop between a screen's first visit (which includes the page's one-time bootstrap fetches) and a later revisit reads as arithmetic rather than a bug. Effectively zero overhead when disabled: instrumentation is one env-var check on the hot path, and the browser stops recording as soon as the server reports it's off.
- **CI pipeline** — GitHub Actions runs lint + tests + build on every push/PR to `main`, catching breakage before Vercel deploys.
- **Tests** — over 800 Vitest tests: the pure rules (search, scripture, stems, schedules, comments, ratings, captions), the auth, role and group checks, and the Lua scripts run against a **real redis-server** (CI installs one; locally those suites skip without it). New tests are checked by breaking the code they cover and confirming they fail.
- **Scheduled jobs** — a Vercel cron (`vercel.json`) runs the transcript collector daily; off until `CRON_SECRET` is set, and gated by that secret alone (see Configuration).
- **Route authorization tests** — a table-driven suite over every `pages/api/admin/*` route proving each one rejects a signed-out caller, an approved viewer, and a staff member holding every capability **except** the one that route needs. It reads the directory at test time, so a newly added admin route is covered automatically and an ungated one fails the build.

## Series, notes, live events and staff tools

For viewers:

- **Search opens at the right moment** — a result found in a transcript shows the line and its time, and opens there. A phrase split across two lines is found too.
- **Series and "Up next"** — `/series` lists ordered sets of videos with each person's progress; the watch page says "Part 2 of 6" and offers the next one when a video ends. Each person sees only the videos they may watch, numbered without gaps.
- **Replies and reports on comments** — replies go one level deep. The author of a comment is told of a reply, and moderators of a report, by push notification where push is set up (no email). Anyone can report a comment; each person counts once and is not named.
- **My notes** — private notes at a moment of a video, listed at `/my-notes`. Nobody else can see them in the portal, staff included; they are in an owner's backup file.
- **Clip links** — *Share a clip* copies a link with a start and an end (`?t=730&end=870`); playback stops at the end. It gives nobody access.
- **Passages mentioned** — Bible passages *said* in a recording ("Philippians chapter two, verses five to eight") are shown under it and count in Browse by book and passage search.
- **Required viewing** — what a viewer's groups have been asked to watch, by when, and what is left, on the homepage.
- **Live events** — `/live` plays a stream from YouTube, Vimeo, Cloudflare Stream or bunny.net for the people it is for. Its address is handed out only to them, and only from 15 minutes before the start.
- **Weekly email** _(opt-in, on the activity page)_ — new videos, required viewing and unfinished videos, worked out with that person's own access. Every email has a one-click unsubscribe that needs no sign-in.

For staff, in `/admin` → **Tools**. Each section appears only for those who hold its capability:

| Section | Needs | What it does |
|---|---|---|
| Series | `videos:manage`, no group limit | Create, order and delete series |
| Required viewing | `groups:manage`, no group limit | Ask groups to watch videos by a date, and see who has finished |
| Live events | `videos:manage`, no group limit | Schedule a stream for everyone or for some groups |
| Comments | `comments:manage` | Reported comments first, then the latest on every video; keep or remove |
| Transcripts | `videos:manage` | Correct a line, or a misheard word everywhere; corrections are put back if the transcript is fetched again |
| Drop-off | `analytics:read` | How many viewers played each twentieth of a video |
| Export | the same capability as the screen (`viewers:manage`, `shares:manage`, `analytics:read`, `audit:read`), no group limit | CSV files of viewers, share links, watch activity and the audit log |
| Backup | owners only | Download everything the portal stores, and restore it |

Staff limited to certain groups see only those groups' videos here, and never an address they could not see elsewhere.

## Courses, groups, handouts, listening, languages and more

For viewers:

- **Speakers and topics** — `/browse` filters the library by either; each speaker has a page. Only videos the viewer may watch are counted or named.
- **Handouts** — files, links and discussion questions beside the player, for people who can watch the video. A file passes through the portal, which checks access every time; storage addresses are never given out.
- **Courses and certificates** — a series with a quiz after some of its parts, and a printable certificate for whoever watches every part and passes every quiz. Answers are marked on the server and never sent to the browser.
- **Group pages** — `/groups`: a note from the leader, what the group has been asked to watch, and a discussion only its members see. Leaders also see how each member is getting on, by name and never by address.
- **Live events** — a reminder on the day, a calendar entry, chat while it is on, and a link to the recording afterwards.
- **Ask the library** _(needs an AI key)_ — `/ask` answers from what is said in the videos that person may watch, in any language, with links to the moments it came from. It says so when it finds nothing.
- **Summaries** — a few paragraphs under the player. Staff write them, or have one drafted from the transcript and then edit and save it; a draft is never shown to viewers.
- **Listen only, and save for offline** _(off until staff turn it on)_ — plays on with the screen off; saved recordings play at `/downloads` with no connection. The podcast feed uses the audio file when there is one.
- **Big screen** — `/tv`: large cards, worked with a remote's arrows and OK.
- **Languages** — menus, buttons and the portal's emails in English, Spanish, French, Portuguese or Simplified Chinese. It follows the browser until the viewer chooses on their activity page.

More sections in `/admin` → **Tools**:

| Section | Needs | What it does |
|---|---|---|
| Speakers and topics | `videos:manage`, no group limit | Tag many videos at once, rename a tag everywhere, describe a speaker |
| Handouts | `videos:manage`; on a series, no group limit | Upload files (25 MB each), add links and questions |
| Courses | `videos:manage`, no group limit | Quizzes, the pass mark, and (with `viewers:manage`) who has taken it |
| Group pages | `groups:manage` and `viewers:manage`, no group limit | Open a page for a group and choose its leaders |
| Summaries | `videos:manage` | Write, or draft from the transcript |
| Listening | `videos:manage`, no group limit | Turn on listening and saving for offline; see how many videos have audio |
| Live events | as before | Now also chat, the recording, and *Tell people now* (a push notification) |
| Backup | owners only | Now also the encrypted weekly ones |

Live chat can be tidied by anyone with `comments:manage`.

## Playlists, reading plans, events, translations and recordings

For viewers:

- **Playlists** — `/library`: named lists and a *Favorites*, filled from a video's page, and shared with a group if they like. Each member sees only the videos they may already watch, and the sharer's name, never their address. *My list* stays as it was.
- **Picked for you** — on the homepage: the next part of a series, videos by the same speaker or on the same topic as what they watched, and what their group is watching. Each says why. No AI, and nothing leaves the portal.
- **Bible reading plans** — `/plans`: a passage a day with a link to its text on BibleGateway, recordings on that passage, a tick for each day, and the day's reading each morning by notification or email for those who ask.
- **Transcripts and captions in other languages** — when staff have published them.
- **Watch together** — from a group's page: one person leads and everyone's player follows, with a chat beside it.
- **Events** — now also places to go. Sign up, a waiting list when places are limited, and a check-in page opened by the code at the door. People who signed up or came are sent the recording.
- **Questions and polls** — during an event. Questions are voted up; each person answers a poll once.

More sections in `/admin` → **Tools**:

| Section | Needs | What it does |
|---|---|---|
| New videos | `videos:manage`, no group limit | Drafts a title, summary, speaker, topics, chapters and discussion questions from the transcript, to change and save in one go _(drafting needs an AI key)_ |
| Recordings | `videos:manage`, no group limit | Fetches the recording of an event that asked for it, and brings in any video file by its address |
| Translations | `videos:manage` | Translates a transcript, for staff to read and publish beside the video and in its player _(needs an AI key)_; also puts a corrected transcript into the player |
| Reading plans | `videos:manage`, no group limit | Write a plan, or spread books of the Bible over a number of days |
| Events | as before; `viewers:manage` for who signed up | Now also a place, sign-up, places, questions, recording, the door poster, and checking people in |
| All portals | owners only | Shown when portals are linked: copy videos between them, see and change who may use each, and read their activity together |

Questions and polls are run by anyone with `comments:manage`.

## Publishing, prayer, serving, families, clips and giving

For viewers:

- **Prayer** — `/prayer`: ask the whole portal or one group, with or without a name; tap *I prayed*; say later how it was answered, and those who prayed are told. Nobody is shown who prayed, only how many.
- **Sermon notes** — beside the video: an outline with words missing, filled in while watching, saved by itself, and printed or saved as a PDF. What a person writes is theirs alone.
- **Serving** — `/serving`: say yes or no to a place at an event, offer it to others who do the same thing, and be reminded about three days before.
- **Search by meaning** — a button beside the ordinary search finds talks about the same thing in other words or another language, at the right moment.
- **Listen in another language** — a computer voice reads a translation staff approved, in time with the video or alone.
- **Family** — `/family`: add children, choose a number, and hand over the device. A child sees only videos marked as suitable that the parent may watch, each child keeps their own place, and nothing else in the portal opens until the number is typed.
- **Giving** — `/giving`: once or every month, on Stripe's own page, with a statement for each year.

More sections in `/admin` → **Tools**:

| Section | Needs | What it does |
|---|---|---|
| Publishing | `videos:manage`, no group limit | *New videos start hidden*, whichever way they arrive, until someone publishes them to everyone or to chosen groups; also hides a video again |
| Serving | `videos:manage` and `viewers:manage`, no group limit | Roles for each event, who is asked, who is missing, and how often each person has served lately |
| Spoken translations | `videos:manage` | Has a published translation read aloud, to hear and then publish |
| Short clips | `videos:manage` | Upright clips with the words on them: suggested moments _(needs an AI key)_ or your own, made, approved and downloaded |
| Search by meaning | `videos:manage`, no group limit | Prepares the library for it, and starts over |
| Sermon notes | `videos:manage` | Write an outline with the missing words in `[[double brackets]]` |
| Follow-up | `viewers:manage`, no group limit; an owner turns it on | Who has not visited for a month, who is new, and who had a place at an event and was not checked in, with private notes. A group's leader has the same for their group, by name, on its page |
| Children | `videos:manage`, no group limit; an owner turns it on | Which videos are suitable |
| Giving | owners only | Who it goes to, currency, amounts, funds, and what a statement says |
| Prayer wall | `comments:manage`, no group limit | Opens and closes it. Moderators see and can delete every request on its page |

While the follow-up list is on, everyone's own activity page says that it exists and what it shows.

## Configuration knobs (environment)
- `BUNNY_CDN_HOSTNAME` — enables thumbnails.
- `BUNNY_CDN_TOKEN_KEY` — signs thumbnail URLs when the pull-zone token key differs from the embed key.
- `SENTRY_*` — enable error monitoring and source-map upload.
- `NEXT_PUBLIC_VAPID_PUBLIC_KEY` / `VAPID_PRIVATE_KEY` — enable push notifications (both required; generate with `npx web-push generate-vapid-keys`). `VAPID_SUBJECT` optionally overrides the contact URI.
- `CRON_SECRET` — switches on the weekly email (`/api/cron/daily`) and the scheduled transcript collector (`/api/cron/transcripts`, scheduled in `vercel.json`). At least 16 random characters; Vercel sends it to the job automatically. Unset (or shorter), the route answers 404 and collection happens only when an admin opens the Videos tab. The schedule is daily (`0 6 * * *`, UTC) because Vercel's Hobby plan refuses to deploy anything more frequent; on Pro, change it to `*/15 * * * *`.
- `BUNNY_STORAGE_ZONE`, `BUNNY_STORAGE_KEY`, `BUNNY_STORAGE_HOST` — file storage for handouts, backups and audio
- `BACKUP_KEY` — switches on the weekly encrypted backup
- `BUNNY_AUDIO_HOSTNAME`, `BUNNY_AUDIO_TOKEN_KEY` — serve the converted audio files
- `ANTHROPIC_API_KEY`, `AI_MODEL`, `AI_DAILY_LIMIT` — Ask the library and summary drafts
- `ANDROID_APP_ID`, `ANDROID_CERT_SHA256` — link a packaged Android app to this site
- `CLOUDFLARE_ACCOUNT_ID`, `CLOUDFLARE_STREAM_TOKEN`, `VIMEO_TOKEN` — fetch the recordings of live events
- `PEER_PORTALS`, `PEER_SECRET` — link portals that share an owner
- `VOYAGE_API_KEY`, `VOYAGE_MODEL` — search by meaning
- `STRIPE_SECRET_KEY` — giving
- `GOOGLE_TTS_KEY` — spoken translations; a secret of the GitHub repository, not of the website
- `RESEND_API_KEY` — enable emailing/resending share links via Resend. `MAIL_FROM` optionally sets the from address (a Resend-verified sender; defaults to `onboarding@resend.dev`).
- `GEO_WHITELIST` — comma-separated ISO country codes allowed for viewers when the viewer geo toggle is on _(admin, Settings tab)_; the toggle itself defaults to off.
- `ADMIN_GEO_WHITELIST` — same, but for admins, with its own separate toggle (also off by default).
- `ADMIN_GEO_BYPASS_EMAILS` — comma-separated admin emails that always skip the admin geo check regardless of country; arm this before travel, since env var changes need a redeploy.
- `QUERY_MONITOR_ENABLED` — enable the Query Monitor / performance panel (single var, no rebuild needed; accepts `true`/`1`/`on`/`yes`).

## Known gaps / not yet implemented
- **A group limit is by group, not by collection** — a limited staff member reaches whatever their groups grant, collections included, but cannot manage collections themselves: collections are shared across groups, so creating one or moving a video between them stays with unlimited staff.
- **Verified email addresses in practice** — the enforcement toggle exists, but the Auth0 tenant still has no mail server, so no account can actually verify. Adding a mail provider is the prerequisite for the toggle to be usable rather than just available.
- **Comments cannot be edited** — delete and post again. They are not on public links or share links, whose viewers are not approved accounts.
- **Watch coverage is what the browser reports** — good enough to see who has finished, not proof against someone forging requests. A video counts as finished at 18 of its 20 parts. Drop-off counting starts with this release, so older viewing is not in the chart.
- **A live stream is only as private as its service** — the portal decides who is given the address, not who can use it afterwards. Use an unlisted stream, or one limited to the portal's address.
- **Certificates are encouragement, not proof** — what was watched is what the viewer's browser reported, and nobody sees who answered a quiz.
- **Translations were not checked by native speakers**, cover the viewer's side only (admin is in English), and show English for a moment before they apply. Dates follow the browser, and anything without a translation stays in English.
- **Saving for offline is a copy on someone's device** — it is deleted when they lose access or after 30 days offline, as far as a file on another person's device can be. The watermark is not in it. The same goes for listening: the browser gets a file address that works for four hours for whoever holds it.
- **Live chat is refreshed every few seconds**, not instantly, and each open page costs a few Redis commands each time.
- **Ask the library can be wrong** — it reads machine transcripts. It finds a video by the words said in it, so something never said in so many words may be missed.
- **There is no app in the app stores.** The portal installs from the browser; `ANDROID_APP_ID` lets a packaged Android app open it without a browser bar, but making and publishing one is done outside this repo, as is anything for iOS or a TV platform.
- **Corrected transcripts do not change the player's captions by themselves** — send them from Tools → Translations.
- **Only Cloudflare Stream and Vimeo recordings are fetched** — YouTube offers no file to fetch, so download it from YouTube Studio and upload it. A Vimeo event must be given as a single video's address. A stream from this portal's own bunny library is a video here already.
- **A recording, a file brought in or a copy from another portal is open to everyone when it arrives**, as any upload is, unless *New videos start hidden* is on (Tools → Publishing). The recording of an event limited to some groups is shown to those groups only.
- **Watch together is close, not exact** — pausing and skipping reach the others within about ten seconds, and a browser makes each person press play once. Each open page costs a few Redis commands every five seconds.
- **Translations are made by a machine** and are as good as whoever reads them before they are published.
- **A check-in shows that someone had the code**, not that they were in the room.
- **A private link sent to one person opens a hidden video.** Hiding is about the library, lists, search, feeds and public pages.
- **What "new videos start hidden" means when it is turned off again**: whatever arrived while it was on stays hidden until published. Publishing a video to chosen groups shows it to those groups and nobody else, whatever else is set for it.
- **A prayer request without a name is not anonymous to the portal**: the record holds who wrote it, so that they can change it, and the form says so. Staff do not see it on any page.
- **Children's mode is as strong as the parent's sign-in.** It is held on the server, so clearing the browser does not lift it, but signing out does, and a browser that signs the parent in again without a password lets a child do the same. Pages already open in other tabs are not closed, and audio saved for offline stays on the device. Redis going down keeps a child's browser locked, and may refuse others too until it is back.
- **Search by meaning sends transcripts, and the words searched for, to Voyage AI.** It only covers videos with a transcript.
- **Spoken translations are a computer voice** reading a machine's translation, sent to Google. Long sentences are sped up to keep time. Chinese and Brazilian Portuguese voice names have not been tried against the real service.
- **Clips leave the portal.** Once posted, anyone can share them. The crop is fixed (left, middle, right or the whole picture) and does not follow a speaker who walks about.
- **Giving shows what Stripe holds.** Removing a viewer does not stop their monthly gift: stop it in Stripe first. Whether a statement satisfies your tax office is for you to check.
- **None of the services above has been tried for real**: Voyage AI, Google's voices and Stripe were stood in for in the tests. Make one test of each before telling people, with Stripe's test key first.
- **Linked portals trust one another's servers** — anyone holding `PEER_SECRET` can act as an owner in all of them.
- **Spoken passages come from machine transcripts** — only when the book is named in full with a chapter or verse, and an existing library fills in 25 videos per search.
- **A backup holds personal data** — a downloaded one is not encrypted, and the weekly ones cannot be opened without `BACKUP_KEY`. Restoring one brings back people and share links removed since it was made. Transcripts, push subscriptions and podcast links are left out.
- **Search matches a phrase, not a translation of one** — every language bunny produced is searched, but each as written: searching "lost sheep" finds a sermon that says it in English, not one that only says "oveja perdida". Accents are part of a word ("donde" does not find "dónde"), as they already were for the default language.
- **Automatic transcript collection is daily unless you are on Vercel Pro** — bunny has no webhook, so finished transcriptions are collected when an admin opens the Videos tab and by a scheduled job. On Hobby the job may only run once a day (Vercel's rule), so without an admin visit a transcript can take up to a day to appear; on Pro the schedule can be every 15 minutes. The job is off until `CRON_SECRET` is set. A job bunny never finishes is given up after three days (long enough for at least two scheduled attempts) and has to be fetched with the button.
- **AI chapters are suggestions, and staying that way is the design** — bunny can generate chapters from the transcript, but nothing on that path writes to the stored list: suggestions are read back read-only (`lib/aiChapters.js`) and land in the admin's textarea, where a person accepts them. A background write would be a second writer for the same field, which is how hand-written chapters get silently replaced. **The field names bunny returns (`title`/`start`) come from its docs, not from a live job** — this has never run against a real transcription, so the reader accepts a few spellings and reports what it could not read rather than returning an empty list.
- **The library is read up to 1,000 videos** — bunny hands videos over 100 at a time, and every list that means the whole library (the homepage, search, Browse by book, the admin Videos tab, Analytics, the podcast feed) reads up to 10 pages. Past that, the Videos tab, Analytics and a search say so rather than presenting a partial library as the whole one. Single videos (watch page, ratings, My List, transcripts, public links) are looked up directly, so any video opens from its own link whatever the size of the library.
- **Passages are read from titles and notes only** — not from what was said. The 66-book Protestant canon only; translations are ignored, and verses are checked against a ceiling of 176 rather than each chapter's real length. Browsing is by book; there is no chapter-by-chapter view.
- **Audio-only podcast renditions** — the feed links whichever Bunny rendition `PODCAST_MEDIA_FILE` names, defaulting to a video file. Whether the library exposes an audio-only rendition, and whether the pull zone serves referrer-less token requests, are both unconfirmed — see the README's podcast section.
