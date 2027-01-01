# Product vision and sprint plan

**Vision:** Stopover is the easiest way for RVers to save the places they pass and actually go back — and the most direct way for the small businesses along their routes (campgrounds, RV parks, attractions, museums, RV service shops) to reach travelers who are already headed their way.

**Customers:** RVers use Stopover free. Paying customers are **small and medium businesses (SMBs)** that want to be found by RVers planning trips near them.

Each sprint records goal, deliverables, acceptance and outcome. Dates are when the work landed.

## Current maintenance: PostgreSQL 19

Move local Compose to PostgreSQL 19 with a separate volume, retained PostgreSQL 17 backup and restore verification. Acceptance: legacy startup fails safely until migration; synthetic data and RLS survive restore and restart. See [upgrade guide](docs/POSTGRES-UPGRADE.md).

## Completed

### Sprint 1 — MVP (Nov 2 2026) ✅
Save places, trip planner with stops along a driving route, Supabase accounts with row-level security, GitHub Pages deploy, Capacitor shells.
**Outcome:** Live at drakeg.github.io/stopover; used by the founder and co-pilot.

### Sprint 2 — Usable on the road (Nov 2) ✅
One-tap Quick add (GPS + sign text), editing/moving pins, pasted coordinates and map links, whole-trip links to Google/Apple Maps.

### Sprint 3 — Accounts (Nov 2) ✅
Forgot/reset password, Account page, preferences, GPX/CSV export, account deletion; searchable/filterable saved-places list with state/city.

### Sprint 4 — Discovery and routing (Nov 2) ✅
Nearby attraction suggestions ranked by direction of travel (OSM Overpass); "Route several" with optimal stop order (OSRM table + exact solver).

### Sprint 5 — Shared lists (Nov 2–3) ✅
Lists with invite links, members, live sync (Supabase Realtime), move places between lists, added-by labels.

### Sprint 6 — History, duplicates, reviews (Nov 5) ✅
Been-there tab, duplicate warning across lists, community star ratings with RV parking/cost/notes.

### Sprint 7 — Meet-ups (Nov 5) ✅
"I'm here"/"I'm going" check-ins with per-check-in visibility, friends (invite links + list mates), in-app messages, block and report.

### Sprint 8 — Trust, safety and operations (Nov 8–19) ✅
Security/dependency PRs reviewed and merged, privacy policy and terms pages, moderation (report reviews, admin screen, suspensions), database keep-alive. Follow-up (Dec 4): report check-ins + moderator "End check-in" (migration applied Dec 5).

## Current

### Sprint 9 — Engineering standards (Nov 19) 🔄
**Goal:** Adopt Mad Mallard standards so work is reviewable, tested in CI and easy to test locally.
- [x] AGENTS, CONTRIBUTING, SPRINTS, BACKLOG, RELEASES, SECURITY, PR template
- [x] CI on every PR (lint, type-check, tests, build, standards audit, badge check)
- [x] README badges (generated + verified)
- [x] Docker Compose + `npm run dev:lan` for phone testing on the local network
- [x] First tagged release [`v0.9.0`](https://github.com/drakeg/stopover/releases/tag/v0.9.0) with release notes
**Acceptance:** CI green on the PR; audit reports nothing missing; badge check clean; `docker compose up` serves the app on the LAN.

## Planned

### Sprint 10 — Business listings MVP (SMB) — in progress
**Goal:** The fastest realistic path to a first paying customer: let a campground or attraction **claim its place** and show up for RVers whose trips pass nearby.
- [x] Business claim request (from any place) → admin verifies or rejects in Moderation
- [x] Business profile: description, RV-specific facts (max length, big-rig parking, hookups, pet policy), website/phone, an offer ("10% off for Stopover travelers")
- [x] Verified-business badge on the place
- [x] Owner can reply to reviews (public, one reply per review; moderators can hide)
- [x] "Featured along your route" in the trip planner for featured businesses within the detour distance (labelled Sponsored); admins set Featured for N days
- [x] Simple dashboard: how many travelers saved, plan to visit, are here now, and reviews (counts only)
- [ ] Payment via a hosted checkout link (no billing code) — **blocked: needs the owner's Stripe account + price**
**Acceptance:** A real business can be claimed, approved, edited and featured end-to-end; travelers can always tell featured results from organic ones; no traveler data beyond counts is exposed to businesses.

### Sprint 11 — Notifications — in progress
- [x] Foreground message alert with inbox shortcut and dismissal (#41)
- [x] In-app notification inbox (🔔): business replied to your review, listing verified/rejected; for admins new claims and reports — live via Realtime (#46)
- [x] Web push alerts per device (messages, review replies, listing updates, admin claims/reports) via Vault + pg_net + `push` Edge Function (#49)
- [x] Email for messages, review replies and listing updates with per-person switches (Sprint 16); sending **needs an email provider (`SMTP_URL`)**
Email (and web push for installed apps) for new messages, friend plans, review replies, and new reports for admins; per-user notification settings.

### Sprint 12 — Launch readiness
- [x] Landing page aimed at businesses: `#/business`, public, linked from the sign-in and app footers (#50)
- [x] Import Google Maps saved places (Takeout CSV/JSON) into a list
- [ ] Custom SMTP for auth emails (needs an email provider)
- [ ] Support email for legal/business pages (needs an address)
- [x] Paid map/geocoding provider behind an Edge Function (Sprint 13)
- [ ] App-store builds (Capacitor 9)

### Sprint 13 — Paid routing, RV profiles, monitoring (Dec 20) — merged, migration applied
**Goal:** Move search and routing behind Edge Functions with a paid provider, route for the actual rig, and see when growth hurts speed or cost.
- [x] `geocode` / `route` Edge Functions: Stadia Maps (Pelias + hosted Valhalla), key as a Supabase secret, per-user rate limit, OSRM/OSM fallback
- [x] RV profiles (`rv_profiles`, owner-only RLS) under Account → My RVs; picker in Plan a trip and Route several
- [x] Valhalla `truck` costing with height/width/length/weight, `hazmat` for propane; warning when the fallback ignored RV limits
- [x] Curated `propane_restrictions` (admins edit) checked against every route; starter tunnels seeded as unverified
- [x] Routing monitoring: `routing_calls` log, admin-only `routing_stats()`, Moderation → Map & routing health with alert thresholds
- [ ] Stadia Standard plan + `STADIA_API_KEY` secret — **needs the owner's Stadia account**
- [x] Admin screen and off-app alerts → Sprint 14
- [x] Deploy the `geocode` and `route` Edge Functions (Dec 29)
**Acceptance:** With no key the app behaves exactly as before; with a key, routes honour the RV's limits and calls appear in the health panel; RLS test passes against the live project.

### Sprint 14 — Routing operations (Dec 25) — merged, live Dec 29
**Goal:** Keep the propane list trustworthy without SQL, and hear about routing trouble without opening the app.
- [x] Moderation → Propane restrictions: add, edit, verify, turn off, delete; verifying needs a source, edits clear it
- [x] Routing health alerts to admins (🔔, web push, email) from a 15-minute job, with daily reminders and no repeats for flapping
- [x] Fallback warning ignores periods when the paid provider is off (it would have fired constantly)
- [x] `private.prune_routing_calls()` scheduled daily; cron log pruned too
- [x] `route` checks restrictions up to the largest allowed reach (20 km) from the route
- [x] Migration applied and `admin-email` / `route` deployed Dec 29, after `routing_ops_rls.sql` passed on the live project in a rolled-back transaction; three jobs active in `cron.job`
- [ ] Owner check in the app: verify a restriction, and *Send me a test alert* arrives on a phone
- [ ] Email delivery — **needs a Resend account and sending domain**
**Acceptance:** An admin can verify a restriction end-to-end in the app; *Send me a test alert* arrives on a phone; three jobs show in `cron.job`; `supabase/tests/routing_ops_rls.sql` passes on the live project.

### Sprint 15 — Own authentication (Dec 30) — merged (#81), live cutover waiting
**Goal:** No vendor's sign-in, and nothing that ties Stopover to one database host.
- [x] Own accounts and API (`web/server`), from madmallard-auth-starter
- [x] Edge Functions, Realtime, Vault, `pg_net` and `pg_cron` replaced by the server
- [x] First-run admin setup on new installs
- [x] In-place conversion that keeps accounts, passwords and data, tested on a copy of the live schema
- [ ] Live cutover — **needs the owner's OK and a backup** ([docs/CUTOVER.md](docs/CUTOVER.md))
**Acceptance:** Both existing accounts sign in with their old passwords and see their lists; a new install needs only `DATABASE_URL`.

### Sprint 16 — Photos, email alerts and better trips (Jan 1 2027) — in review
**Goal:** Everything in the backlog that isn't waiting on an account, a key or a decision.
- [x] Photos on places: up to 6 each, shrunk on the phone, location data removed and checked, visible to the place's list only
- [x] Leaked-password check at sign-up, reset and password change (Have I Been Pwned; never blocks if it can't be reached)
- [x] Email for new messages, review replies and listing updates, with a switch for each (off until `SMTP_URL` is set)
- [x] Trip planner: show only some types, change the stop order, download the trip as GPX
- [x] Dependency alerts: `glob` (#84) and `semver`
- [x] Fixed a map error when leaving a screen while the map was still zooming
**Acceptance:** Photos are invisible outside the list and keep no location data; emails never contain message text; the order and filter chosen in the planner are what opens in Maps and in the GPX. Arrives on the live site with the Sprint 15 cutover.
