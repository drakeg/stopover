# Agent operating instructions — Stopover

Follows [Mad Mallard repository standards](https://github.com/drakeg/madmallard-repository-standards); the project-specific rules below take precedence.

## Before editing

Read README, SPRINTS, BACKLOG, CONTRIBUTING, RELEASES, SECURITY and `.github/workflows/` first. Associate work with the current sprint or a backlog item; urgent break/fix may go first and be documented afterwards.

## Stack and layout

- `web/` — React 19 + TypeScript + Vite single-page app; Leaflet maps; Capacitor for iOS/Android shells.
- `web/server/` — the API. `api.js`, `data.js`, `db.js`, `node.js`, `password.js`, `reset-link.js` come from madmallard-auth-starter; keep Stopover's own code in `app.js`, `maps.js`, `outbox.js`, `pwned.js`. Known differences from the starter: `migrate.js` needs `CONVERT_SUPABASE_AUTH=yes` before converting, `mail.js` exports `sendMail`, `createApi` takes a `checkPassword` hook (`pwned.js`), and `db/convert-supabase.sql` also covers the `private` schema and column defaults.
- `web/db/migrations/` — Postgres schema, row-level security (RLS) and SQL functions, applied by the server on its first request. Live database: Supabase project `bjjfgdxwqzthdjeebbyf` (us-east-1), used as plain Postgres after the cutover in `docs/CUTOVER.md`.
- Free map services (OpenStreetMap Nominatim/Photon/Overpass, OSRM) are called from the browser and `web/server/maps.js` — see README "Map services".

## Commands (run from `web/`)

```bash
npm ci            # install
npm run lint      # oxlint
npx tsc -b        # type-check
npm test          # vitest unit tests
npm run test:db   # disposable Postgres: new install, conversion, RLS (db/tests/rls)
npm run test:api  # API end to end, needs TEST_DATABASE_URL
npm run build     # production build → web/dist
npm run dev:lan   # dev server reachable from phones on the same Wi-Fi
docker compose up # same, in a container (from repo root)
```

## Rules

1. **Branches and PRs.** Work on a feature branch and open a reviewable PR; describe change, tests, risk and rollback. Renovate PRs: run install/test/build/audit, then merge if green.
2. **Database changes** are new files in `web/db/migrations/` (timestamped). Never edit one that has shipped. Every table gets RLS; others' data is exposed only through `security definer` functions that check `app_auth.uid()` and return minimal fields. Name new tables and functions in `web/server.config.js` and grant them to `app_user`. Add a test in `web/db/tests/rls/`.
3. **Privacy.** Never expose emails, last names or live locations to other users. Check-ins attach to places, not GPS tracks. Reviews/check-ins from approximate (road) pins stay private.
4. **Secrets** live in the host's settings. Never commit them or `.env.local`, and never prefix them with `VITE_`.
5. **Badges** live between `<!-- madmallard-badges:start/end -->` under the README H1. Regenerate with the standards toolkit (`scripts/badges.py --mode write`, then `--mode check`); add project-specific badges only outside that block, and only for things verified in this repo.
6. **Git identity** for agent commits: `Claude <noreply@anthropic.com>` (unverified-commit check).
7. **Docs.** Update README / SPRINTS / BACKLOG / RELEASES in the same PR as the behavior change.
8. **Free tier.** Supabase free projects pause after ~7 days idle; `keepalive.yml` prevents it. If the app can't sign in, check the project status first.
9. **Own authentication.** Never add a vendor's sign-in service (Supabase Auth, Clerk, Auth0…) or code that only runs on one database host.
10. **Sprint cadence: large batches.** Each sprint bundles many changes (all ready Sprint/backlog items that fit), not single-item slices. Loop: build a big batch → lint/type-check/test/build → fix → build the next batch → test again. One PR per sprint batch is fine; keep commits per item so review and rollback stay easy.
