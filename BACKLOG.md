# Prioritized backlog

Priorities: **P0** blocks the next paying customer or a safe launch · **P1** high customer value · **P2** nice to have. Reprioritize through reviewed PRs/issues. An item listed here is not done until SPRINTS.md says so.

| Priority | Item | Why | Target | Status |
| --- | --- | --- | --- | --- |
| P0 | CI on PRs, standards docs, badges, Docker/LAN testing | Reviewable, tested changes | Sprint 9 | Done (v0.9.0) |
| P0 | Business claim + approval flow | First thing a paying SMB needs | Sprint 10 | Done (#27) |
| P0 | Business profile with RV facts + offer; verified badge | Core value for campgrounds/attractions | Sprint 10 | Done (#27) |
| P0 | "Featured along your route" (labelled) in trip planner | What businesses pay for: travelers headed their way | Sprint 10 | Done (#27) |
| P0 | Payment via hosted checkout link | Get paid without building billing | Sprint 10 | **Blocked: needs Stripe account + price decision** |
| P1 | Business dashboard (saves, plans, check-ins counts) | Shows ROI → renewals | Sprint 10 | Done (#27) |
| P2 | Moderator can hide an owner reply; reports cover review + reply | Moderation completeness | Sprint 10 | Done (#29) |
| P1 | Owner replies to reviews | Businesses expect it | Sprint 10 | Done (#28) |
| P1 | Email/web-push notifications (messages, plans, reports, replies) | Messages and reports go unseen today | Sprint 11 | In progress: message alert (#41), in-app inbox (#46), web push (#49), email with per-person switches (Sprint 16) done; sending waits on `SMTP_URL` |
| P1 | SMTP + support email address | Password-reset email needs `SMTP_URL`; legal pages need contact | Sprint 12 | Blocked: needs email provider/address |
| P1 | Paid geocoding/places provider via the server | Free OSM services aren't for public apps | Sprint 13 | Built: Stadia behind the server's `geocode`/`route` with OSRM/OSM fallback, per-user rate limit. Stadia terms checked: storing geocodes needs Standard plan+. Waiting on the key |
| P1 | Business-facing landing page + outreach via the founder's RV YouTube channel | Distribution to both sides | Sprint 12 | Landing page done (#50); outreach planned |
| P1 | Choose a license | Repo is public | — | Done: MIT (#33) |
| P2 | Report button on check-in notes | Completes moderation coverage | Sprint 8 follow-up | Done (migration applied Dec 5 2026) |
| P2 | RV-aware routing (height/weight/propane) | Big differentiator, needs paid routing data | Sprint 13 | Built: `rv_profiles`, Valhalla truck costing, curated `propane_restrictions` with an admin screen (Sprint 14) |
| P2 | Monitoring: map/routing usage and performance | Know when growth hurts speed or cost | Sprint 13 | Built: `routing_calls` + admin health panel with thresholds; off-app alerts to admins (Sprint 14). Next: re-evaluate providers if cost/latency degrades |
| P2 | Photos on places | Remember why you saved it | Sprint 16 | Done: list members only, stored in the database |
| P2 | Photos on reviews | Richer listings | — | Backlog: public, so needs reporting and moderation first |
| P2 | Trip planner: filter by type, reorder stops, GPX export | Plan the day, not just the road | Sprint 16 | Done |
| P2 | Import Google Maps saved lists | Faster onboarding | Sprint 12 | Done (Takeout CSV/JSON; list rows without pins must be added by search) |
| P2 | App-store releases (iOS/Android) | Discoverability, push notifications | Sprint 12 | Backlog |
| P2 | Leaked-password check at sign-up and password change | Was a paid Supabase feature; now ours | Sprint 16 | Done |

## Commercial notes

- **Who pays:** campgrounds/RV parks, roadside attractions and small museums, RV service/repair shops near highways. They already pay for directory listings and ads; Stopover's edge is reaching RVers *whose saved routes pass within their detour range*.
- **Fastest path:** founder-led sales — 5–10 businesses on routes the founder travels and features on the channel; hand-approve claims; hosted checkout link; monthly plan.
- **Pricing hypothesis (to validate):** free claimed profile; paid "Featured" plan at roughly $19–49/month per location. Test with the first 5 businesses before building tiers.
- **Guardrails:** featured results are always labelled; businesses only see aggregate counts, never traveler identities or locations.

- PostgreSQL 19 local upgrade: verify CI restore, RLS and restart before merging; see [upgrade guide](docs/POSTGRES-UPGRADE.md).
