# Stopover

<!-- madmallard-badges:start -->
![Docker](https://img.shields.io/badge/Docker-2496ED?logo=docker&logoColor=white) ![Docker Compose](https://img.shields.io/badge/Docker%20Compose-2496ED?logo=docker&logoColor=white) ![PostgreSQL](https://img.shields.io/badge/PostgreSQL-4169E1?logo=postgresql&logoColor=white)

[![ci](https://github.com/drakeg/stopover/actions/workflows/ci.yml/badge.svg)](https://github.com/drakeg/stopover/actions/workflows/ci.yml) [![deploy](https://github.com/drakeg/stopover/actions/workflows/deploy.yml/badge.svg)](https://github.com/drakeg/stopover/actions/workflows/deploy.yml) [![keepalive](https://github.com/drakeg/stopover/actions/workflows/keepalive.yml/badge.svg)](https://github.com/drakeg/stopover/actions/workflows/keepalive.yml) [![release](https://github.com/drakeg/stopover/actions/workflows/release.yml/badge.svg)](https://github.com/drakeg/stopover/actions/workflows/release.yml) [![License](https://img.shields.io/github/license/drakeg/stopover)](https://github.com/drakeg/stopover/blob/HEAD/LICENSE) [![Issues](https://img.shields.io/github/issues/drakeg/stopover)](https://github.com/drakeg/stopover/issues) [![Pull requests](https://img.shields.io/github/issues-pr/drakeg/stopover)](https://github.com/drakeg/stopover/pulls)
<!-- madmallard-badges:end -->

<!-- stopover-badges: project-specific, maintained by hand (see AGENTS.md) -->
![React](https://img.shields.io/github/package-json/dependency-version/drakeg/stopover/react?filename=web%2Fpackage.json&label=React&logo=react&logoColor=white&color=149eca) ![TypeScript](https://img.shields.io/github/package-json/dependency-version/drakeg/stopover/dev/typescript?filename=web%2Fpackage.json&label=TypeScript&logo=typescript&logoColor=white&color=3178c6) ![Vite](https://img.shields.io/github/package-json/dependency-version/drakeg/stopover/dev/vite?filename=web%2Fpackage.json&label=Vite&logo=vite&logoColor=white&color=646cff) ![Leaflet](https://img.shields.io/github/package-json/dependency-version/drakeg/stopover/leaflet?filename=web%2Fpackage.json&label=Leaflet&logo=leaflet&logoColor=white&color=199900) ![Capacitor](https://img.shields.io/github/package-json/dependency-version/drakeg/stopover/@capacitor/core?filename=web%2Fpackage.json&label=Capacitor&logo=capacitor&logoColor=white&color=119eff) ![Vitest](https://img.shields.io/github/package-json/dependency-version/drakeg/stopover/dev/vitest?filename=web%2Fpackage.json&label=Vitest&logo=vitest&logoColor=white&color=6e9f18) ![Node.js 26](https://img.shields.io/badge/Node.js-26-5fa04e?logo=nodedotjs&logoColor=white) ![PostgreSQL RLS](https://img.shields.io/badge/PostgreSQL-row--level%20security-4169e1?logo=postgresql&logoColor=white)

[![Release](https://img.shields.io/github/v/release/drakeg/stopover?include_prereleases&sort=semver&logo=github)](https://github.com/drakeg/stopover/releases) [![Website](https://img.shields.io/website?url=https%3A%2F%2Fdrakeg.github.io%2Fstopover%2F&label=drakeg.github.io%2Fstopover)](https://drakeg.github.io/stopover/) [![Renovate](https://img.shields.io/badge/dependencies-Renovate-1a1f6c?logo=renovatebot&logoColor=white)](https://github.com/drakeg/stopover/pulls?q=author%3Aapp%2Frenovate) [![Last commit](https://img.shields.io/github/last-commit/drakeg/stopover)](https://github.com/drakeg/stopover/commits/main) [![Commit activity](https://img.shields.io/github/commit-activity/m/drakeg/stopover)](https://github.com/drakeg/stopover/pulse)

Save the places you drive past. Find them again when you're headed that way.

- **Save a place** three ways: where you are right now (GPS), by search, or by tapping the map. Add a type and notes ("check RV parking").
- **Your list** syncs across phone and computer through your account. Mark places as *Been* when you visit.
- **Plan a trip**: pick a start (or use your location) and a destination, choose how far off the route you're willing to go (5–100 mi), and get your saved places in the order you'll reach them, with the mile marker and distance off route. *Go* hands off to Apple Maps or Google Maps.
- **Save trips** to pull up again later.

One codebase runs as a website, installs to a phone home screen, and builds into native iPhone and Android apps with Capacitor.

## Project docs

[Sprints](SPRINTS.md) · [Backlog](BACKLOG.md) · [Releases](RELEASES.md) · [Contributing](CONTRIBUTING.md) · [Agent instructions](AGENTS.md) · [Security](SECURITY.md)

## Layout

```
web/                 React + TypeScript app (Vite)
  src/lib/geo.ts       geocoding, routing, and the stops-along-route math
  src/lib/geo.test.ts  tests for the route math
  src/components/      screens
  server/              the API: accounts, data, maps, push and email
  db/migrations/       database schema and row-level security
  shared/              routing helpers used by both
  capacitor.config.ts  native app config
```

## Run it

**Existing PostgreSQL 17 Compose installs:** stop the stack and follow the [backup and restore upgrade guide](docs/POSTGRES-UPGRADE.md) before starting PostgreSQL 19. Do not delete the old volume.

**On your network (test on a phone on the same Wi-Fi):** `docker compose up` from the repo root, or `cd web && npm run dev:lan`, then open `http://<this-computer's-IP>:5173`. `docker compose --profile preview up preview` serves the production build on :4173.


```bash
cd web
npm install
cp .env.example .env.local   # point DATABASE_URL at any empty PostgreSQL 15+
npm run dev        # site and API on http://localhost:5173
npm test
npm run build && npm start   # production build and API on :3000
```

The database sets itself up on the first request, and the first visit asks you to create the admin account.

## Hosting

The site and its API run together, on any host that runs Node or Docker, with any PostgreSQL 15+. Nothing depends on a login provider.

- **Vercel (free plan works):** import the repo, set **Root Directory** to `web`, add `DATABASE_URL`, deploy, then open the site and create the admin account.
- **Docker:** `docker compose --profile preview up -d preview` runs the production build and its database on :4173.

Settings are listed in [`web/.env.example`](web/.env.example). GitHub Pages can't run the API, so the old address only forwards to the new one (`deploy.yml`, once the repository variable `SITE_URL` is set). Moving the live site off Supabase Auth: [docs/CUTOVER.md](docs/CUTOVER.md).

## Phone apps (Mac)

Needs Xcode (iPhone) and/or Android Studio. The apps open the hosted site, so set its address first.

```bash
cd web
export STOPOVER_URL=https://your-site.example
npx cap add ios        # once
npx cap add android    # once
npm run ios            # build, sync, open in Xcode
npm run android        # build, sync, open in Android Studio
```

Location permission text — add once after `cap add`:

- **iOS** `ios/App/App/Info.plist`: `NSLocationWhenInUseUsageDescription` → "Stopover uses your location to save the place you're at and to start trips from where you are."
- **Android** `android/app/src/main/AndroidManifest.xml`: `ACCESS_COARSE_LOCATION` and `ACCESS_FINE_LOCATION` permissions.

Until then, the website can be installed on a phone from Safari/Chrome → *Add to Home Screen*.

## Map services

| Job | Service now | Notes |
|---|---|---|
| Map tiles | OpenStreetMap | Free; fine for personal use |
| Search / address lookup | Stadia Maps geocoding via the server; falls back to OSM Photon + Nominatim | Stadia needs `STADIA_API_KEY`; reverse lookup stays on Nominatim (it returns city/state codes) |
| Driving routes | Stadia Maps (hosted Valhalla) via the server, RV-aware `truck` costing; falls back to the OSRM demo server | OSRM ignores RV limits — the app says so when that happens |
| Drive-time matrix ("Route several") | OSRM public demo server | Free, best-effort, no uptime guarantee |
| "What's nearby" suggestions | OSM Overpass API (overpass-api.de, kumi.systems fallback) | Free; ~10,000 requests/day guidance; not meant as a public app's backend |

Browser code lives in `web/src/lib/geo.ts` and `MapView.tsx`; the paid provider sits behind `web/server/maps.js` (shared logic in `web/shared/`), so the key never ships in the app.

**Turning on Stadia Maps.** Set `STADIA_API_KEY` on the server. Until then the app uses the free services.

Stadia's terms allow permanent storage of geocoded results (Stopover saves place coordinates) only on a **Standard plan or higher**; stay on the fallback until then. Calls are signed-in only and rate limited per user (30 searches / 20 routes a minute).

**RV-aware routing.** Account → My RVs stores height, width, length, weight and propane (owner-only). The planners route with Valhalla `truck` costing (`hazmat` on when carrying propane), and every route is checked against `propane_restrictions`, a curated list admins maintain because OSM tunnel tags are patchy. Seeded rows are marked unverified until an admin checks the source.

Admins add, edit, verify, turn off and delete them under Moderation → **Propane restrictions**. A row needs a source link before it can be verified, and changing its place, reach, rule or source sends it back to “To check”.

**Monitoring.** Each search and route is logged to `routing_calls` (latency, status, provider, fallback, credits). Admins see calls, errors, fallback rate, p50/p95 latency and credits under Moderation → Map & routing health, with warnings above 5% errors, 20% fallbacks or 3 s p95 (10+ calls; fallbacks count only against calls that tried the paid provider, so nothing fires while Stadia is off). The thresholds live in one place, `private.routing_health`.

**Off-app alerts.** The server checks the last 24 hours after searches and routes, at most every 15 minutes. When a warning starts, and once a day while it lasts, every admin gets a 🔔 notification, a web push on devices with alerts on, and an email if email is set up. A warning must stay clear for 6 hours before it counts as new. *Send me a test alert* in the health panel tests the whole path. To turn on email, set `SMTP_URL` and `MAIL_FROM`.

The same check deletes routing logs older than 90 days, so nothing needs a scheduler.

## Adding places on the road

Quick add grabs GPS the moment it opens and saves right there. In the background it looks up attractions,
historic sites, parks, viewpoints, waterfalls, caves and campgrounds within 25 miles, ranked closest first,
Wikipedia-notable places higher, and **ahead of you** above behind (using the phone's direction of travel when moving).
Typing the sign narrows the list; if nothing nearby matches, it searches any named place within 50 miles.
Tapping a suggestion saves its exact spot and type instead of the road.

## Routing several places

In My places, **Route several…** → tick places → choose a start (defaults to current location) and an ending
(last stop, back to start, or somewhere else). The best order comes from real drive times (OSRM table), solved
exactly for up to 12 stops and by nearest-neighbour + 2-opt above that; it falls back to straight-line distance if
the drive-time server is down. Opens in Google or Apple Maps, split into parts if the trip has more stops than one link holds.

## Been there, duplicates and reviews

- **Been there:** tapping *Been* moves a place to the *Been there* tab with the date (editable), instead of hiding it.
  *Undo* moves it back. Trip planning skips places you've been.
- **Duplicates:** before saving, Stopover checks every list you're on (to-visit and visited) for the same place —
  same OpenStreetMap feature, a similar name nearby (up to 30 mi when a pin came from the road), or the same spot.
  You can open the existing one or save anyway. Nearby suggestions you already have are tagged *saved* / *been there*.
- **Reviews:** after a visit, rate 1–5 stars with RV parking, cost, notes and visit date. Reviews are shared with
  all Stopover users (first name only) and matched to the same real place across everyone's lists by OSM id or by
  spot + similar name (`pg_trgm`). Reviews of places whose pin is only "where we were on the road" stay private until
  the pin is fixed. Star averages show in My places and on trip stops; the place screen lists the reviews.
- DB: `reviews` (RLS: own rows only), `place_reviews()` / `review_summaries()` return only public fields.

- **Photos:** up to 6 per place, seen by everyone on its list. The app shrinks them to about 350 KB and removes location data
  before sending; the server refuses photos that still have it. They're stored in the database (`place_photos`, reached only through functions),
  at most 200 per account.

## Meet up

- **I'm here** (from a place's screen): checks your distance to the pin, optionally fixes a pin saved from the road,
  and stays on for 4 hours or until *I've left*. Checking in somewhere else ends the previous one.
- **I'm going**: pick a day; shows until the end of that day.
- **Who sees it** (per check-in; default set in Account → Meet-ups & privacy): *No one*, *Friends*, or *Everyone*.
  Others only see first name, rig, place, when and an optional note — never live location, last name or email.
- **Friends**: friend invite links (single-use, 7 days) plus everyone on a shared list with you.
- **Messages**: you can message someone whose check-in you can see, a friend, or someone who messaged you.
  New messages appear within 5 seconds in an open chat and 30 seconds elsewhere, unread badge on the Meet up tab, foreground message alert with an inbox shortcut and dismissal, block and report in every conversation.
  Brakes: 60 messages/hour and 20 new conversations/day per person.
- **Meet up tab**: messages, your check-ins, friends' plans (here now / coming up), friends and invites.
- DB: `checkins`, `friendships`, `friend_invites`, `blocks`, `messages`, `reports`; others' check-ins only via
  `who_is_at()`, `presence_summaries()`, `friends_plans()`.

## Notifications

The 🔔 in the header is an in-app inbox, refreshed every minute. Rows in `public.notifications` are written only by the database (triggers and jobs):

- a verified business replied to your review;
- your business claim was verified or not approved;
- for admins: a new business claim, a new report, or a map & routing health warning (from the routing check).

Tapping one marks it read and opens Account or Moderation. Read notifications are cleaned up after 90 days.

**Alerts (web push).** Account → *Alerts on this device* subscribes the browser (on iPhone/iPad, only once Stopover is added to the Home Screen). How a push travels:

1. Triggers on `notifications` and `messages` call `private.push`.
2. `private.push` adds a row to `private.outbox`.
3. Right after the request that caused it, the server (`web/server/outbox.js`) takes the row and sends standard Web Push to each device the user registered, and removes any that have expired.

Message alerts carry the sender's first name only, never the text. The server makes its own signing keys the first time someone turns alerts on and keeps them in `private.server_keys`. 

**Email.** Once `SMTP_URL` is set, new messages, review replies and listing updates are also emailed to confirmed addresses, with a switch for each under Account → *Email alerts*. Messages send one email per conversation until it's read, without the text or the sender's name.

## Business listings

Public pitch page for owners: `/#/business`

A campground, diner or attraction can **claim its place**. Open the place and tap **Claim it**. Claims arrive under Account → Moderation → Business claims, where an admin verifies them, ideally by calling the business's publicly listed number. Once verified, a listing:

- Shows a ✓ badge on the place, with RV facts (longest rig, big-rig parking, hookups, pets), an offer, a website and a phone number.
- Gives the owner a counts-only dashboard under Account → My business: how many travelers saved the place, plan to visit, are there now, and reviewed it. Owners never see who.
- Lets the owner **reply publicly to reviews** of the place (one reply per review; moderators can hide replies).
- Can be set as **Featured** for N days by an admin (the paid plan). Featured businesses within a trip's detour distance appear under "Featured along your route", always labelled *Sponsored*.

Payment is manual for now; a hosted checkout link is next once a Stripe account and a price are chosen.

## Import from Google Maps

Account → My places → *Import from Google Maps* reads files from [Google Takeout](https://takeout.google.com/):
*Saved* (one CSV per list) and *Maps (your places)* (`Saved Places.json`, starred places). Everything is parsed in the
browser and added to the open list (up to 500 at a time); places already in that list are skipped. Google's list CSVs
often have no coordinates. Those rows are named so you can add them with search.

## Shared lists

Places belong to a **list**. Everyone starts with "My places"; you can make more (Account → Lists).
- **Share:** Account → Lists → *Create invite link* → send it. Links work once and expire after 7 days.
  The person signs in (or signs up) from the link and sees who invited them before joining; they can bring
  their own saved places along.
- **Sync:** everyone on a list can add, edit, mark visited and remove places. Changes appear within 10 seconds
  and whenever the app comes back to the foreground.
- **Owner** can rename the list, remove people and delete the list; others can leave. If the owner deletes
  their account, a shared list passes to the longest-standing member and keeps its places.
- The switcher at the top of My places changes lists; Edit place can move a place to another list.
  Trip planning uses the list that's open. Saved trips are still personal.

Database: `lists`, `list_members`, `list_invites` (row-level security via helpers in a non-exposed `private`
schema); invites go through `invite_info()` / `accept_invite()`; `places.list_id` replaces per-user ownership
(`places.user_id` now means "added by").

## Privacy and terms

Public pages (no sign-in needed) at `/#/privacy` and `/#/terms`, linked from sign-in, sign-up and
Account — use these URLs for app store listings. Text lives in `web/src/components/Legal.tsx`
(plain-language drafts; have them reviewed, and set a support email in `CONTACT_URL`).

## Accounts

Sign-in is Stopover's own code (`web/server/api.js`, from [madmallard-auth-starter](https://github.com/drakeg/madmallard-auth-starter)): scrypt passwords, HttpOnly cookie sessions, one-time emailed links and attempt limits. New passwords are checked against known breaches with Have I Been Pwned, which sees only 5 characters of a hash. Changing your email or password asks for your current password.

Forgot-password emails need `SMTP_URL`. Without it, make someone a one-time link with `DATABASE_URL=… npm run reset-link -- them@example.com https://your-site.example`.

- Sign up (optional name), sign in, **forgot password** → email link → choose a new password
- **Account page** (gear button, top right): name, change email (confirmed by email), change password,
  usual detour distance and preferred maps app, sign out,
  and **delete account** (removes places, trips and profile; required for App Store / Play Store listing)

- **Saved places list** on the Account page: search (names, notes, towns, exits), filter by state, type and
  visited/to-visit, "approximate pins only", sort by newest/oldest/name/state; download the current results as
  **GPX** (Garmin and other GPS apps) or **CSV**. City/state are filled in automatically from each pin.

## Keeping the database awake

Supabase pauses free-plan projects after about a week without activity (the app then can't sign in or load places).
`.github/workflows/keepalive.yml` makes one tiny read every 3 days to prevent that, and fails loudly if the database
doesn't answer (it can't wake a project that is already paused). If it's ever paused anyway: Supabase dashboard → the project → **Restore**.
The free plan allows two active projects per owner, so a restore is refused until another one is paused. A paid Supabase plan never pauses.

## Before opening it to the public

1. **Email sending.** Set `SMTP_URL`, `MAIL_FROM` and `APP_URL`, so addresses are confirmed and people can reset their own password.
2. **Moderation.** Built in: Report on reviews and conversations; admins (rows in `public.admins`, editable only with
   SQL) get Account → Moderation to dismiss reports, hide reviews and suspend accounts. Suspended
   accounts keep their lists but can't post reviews, check in or message, and their reviews/check-ins disappear for
   others. Admins also get new reports and business claims in the 🔔 inbox and as device alerts; they're emailed too once `SMTP_URL` is set.
3. **Privacy policy and terms.** Needed for the app stores and good practice; the app stores locations people save.
4. **Map services.** Move off the free OpenStreetMap search/routing/Overpass servers (see Map services above).
   Overpass asks that public apps run their own instance or use a paid places API (Google Places Nearby, Mapbox, Foursquare).

## Ideas for later

- Photos on reviews (needs reporting and moderation for photos first)
- Remember a saved trip's stop order
