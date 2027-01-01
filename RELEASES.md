# Releases and versioning

## Unreleased maintenance

- Compose moves to PostgreSQL 19 with a guarded, separate data volume and a documented PostgreSQL 17 backup/restore path. See [upgrade guide](docs/POSTGRES-UPGRADE.md).


Stopover uses [Semantic Versioning](https://semver.org/). Until `v1.0.0` (public launch with paying customers and app-store builds) versions are `v0.x.y`: **minor** for new features, **patch** for fixes. Every merge to `main` deploys to Vercel; a **release** is a tagged, documented checkpoint — not every merge.

**Release checklist:** CI green on `main`; database migrations applied and RLS-tested; deployed site checked; README badges verified; SPRINTS/BACKLOG updated; notes below written; then push tag `vX.Y.Z` **or** run Actions → Release with the version — the workflow publishes the GitHub release with these notes. Security fixes may get an expedited patch release.

Use Conventional Commit prefixes as hints, but decide the version by actual user-visible impact.

## Unreleased

- **Photos on places:** open a place and tap *Add photos* (up to 6). Everyone on the list sees them. Location data is removed first.
- **Trip planner:** show only some types of stops, move stops earlier or later, and download the trip as GPX for a GPS.
- **Email alerts:** new messages, review replies and listing updates, each with its own switch under Account. Nothing is sent until `SMTP_URL` is set.
- **Safer passwords:** new passwords known from other sites' data breaches are refused.
- **Security:** `glob` 15.0.20 and the `semver` fix clear the open npm advisories. Build-time only.
- **Migrations:** `20270101140000_photos.sql` and `20270101150000_email_alerts.sql`, applied by the server.
- **Breaking: own sign-in and server.** Stopover no longer uses Supabase Auth, Edge Functions, Realtime, Vault or `pg_cron`. It needs a host that runs its server, plus any PostgreSQL 15+. Existing accounts keep their passwords and sign in once more. Do [docs/CUTOVER.md](docs/CUTOVER.md) before relying on this release: merging alone changes nothing live.
- **New installs** ask the first visitor to create the admin account.
- **Changing your email or password** now asks for your current password, and a password change signs out your other devices.
- **Migration:** `20261230200000_own_server.sql`, applied by the server.
- **Propane restrictions (admins):** add, edit, verify and turn off tunnels, bridges and roads that limit propane, under Moderation. No more SQL.
- **Routing health alerts (admins):** a 🔔 notification and device alert when search or routing has trouble, plus email once a provider is set. Old call logs are now pruned daily.
- **Migration:** `20261225170000_routing_ops.sql` (enables `pg_cron`; applied Dec 29 2026 as production version `20261230045628`; tests in `supabase/tests/routing_ops_rls.sql` passed on the live project first). Edge Functions `geocode`, `route` and `admin-email` (no JWT check) deployed Dec 29 2026.
- **RV-aware routing:** add your rigs under Account → My RVs (height, width, length, weight, propane). Plan a trip and Route several then avoid low clearances and weight limits, and warn about tunnels that ban propane. If the RV-aware router is unavailable the app says the limits weren't applied.
- **Paid map provider (off until configured):** search and routing go through new `geocode`/`route` Edge Functions using Stadia Maps, falling back to the free OpenStreetMap services. Admins get a Map & routing health panel (calls, errors, fallbacks, latency, credits).
- **Dependencies:** Vite 8.4.4, oxlint 1.98, @types/react 19.3.4, supabase-js 2.120.1, TypeScript 7.1, @capacitor/geolocation 9.0.1 (#61–#66).

- **Import from Google Maps:** under Account → My places, choose files from Google Takeout (*Saved* list CSVs or *Maps (your places)* `Saved Places.json`) to add them to the open list. Places already in the list are skipped; rows Google exported without a map pin are listed so you can add them by search.

- **Security:** override `tar` to 8.1.3 (pulled in by `@capacitor/cli`), clearing a high-severity Dependabot alert for symlink-escape bugs during archive extraction. Build-time only; the website is unaffected.

- **Report check-ins:** a Report link next to each traveler under "Other travelers" sends the check-in (and its note) to moderators. Moderators get an **End check-in** action.

- **For businesses page** at `#/business`: what a verified listing and Featured do, and how to claim. It's the link to share with campgrounds and attractions.

- **Notifications:** 🔔 inbox in the header — a business replied to your review, your listing was verified or not, and (admins) new business claims and reports. Live updates; tap to jump to Account or Moderation. Unread-message alert banner (#41).
- **Alerts:** turn on device notifications (web push) under Account — new messages (sender's first name only), replies to your reviews, listing updates, and admin claims/reports, even when Stopover is closed.
- **Dependencies:** Capacitor 9, Vite 8.4, Vitest 5.1 and others (#45).

- **Notifications:** foreground unread-message alert with a direct inbox shortcut and dismissal. Email and background push are not yet available.

- **Business listings:** owners claim a place, Stopover verifies it, and verified businesses show a ✓ badge, RV facts (rig length, big-rig parking, hookups, pets), an offer and contact details. Owners get a counts-only dashboard and can publicly reply to reviews of their place. Featured businesses appear, labelled Sponsored, along travelers' planned routes.

**Migrations:** `20261120150000_businesses.sql` (applied to production Nov 20 2026; RLS tests in `supabase/tests/businesses_rls.sql`), `20261120180000_review_replies.sql` (applied Nov 20 2026; tests in `supabase/tests/review_replies_rls.sql`), `20261202080000_notifications.sql` (applied Dec 2 2026; tests in `supabase/tests/notifications_rls.sql`), `20261202090000_web_push.sql` (applied Dec 2 2026; tests in `supabase/tests/web_push_rls.sql`; needs Vault secrets `push_vapid_private`, `push_hook_secret`). Edge Function `push` deployed. `20261204070000_report_checkins.sql` (applied Dec 5 2026 as production version `20261205013504`; tests in `supabase/tests/report_checkins_rls.sql` re-run and passed Dec 6 2026).

## v0.9.0 — Beta (Nov 20 2026)

First tagged release, covering Sprints 1–9.

- **Places:** quick add from the road, nearby suggestions ahead of you, duplicate warnings, editing and exact pins, been-there history, GPX/CSV export.
- **Trips:** stops along a route within your detour distance, best-order multi-stop routing, open in Google or Apple Maps.
- **Sharing:** shared lists with invite links and live sync; friends; meet-up check-ins with visibility controls; in-app messages with block and report.
- **Reviews:** star ratings with RV parking, cost and notes, shared across travelers.
- **Accounts and trust:** password reset, profile and privacy settings, account deletion, privacy policy and terms, moderation (reports, hidden reviews, suspensions).
- **Engineering:** CI on every PR, standards docs, badges, Docker Compose / LAN testing, database keep-alive.

**Migrations:** all files in `supabase/migrations/` up to `20261114060000_moderation.sql` are applied to production.
