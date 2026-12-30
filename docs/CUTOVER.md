# Moving the live site off Supabase Auth

One time only. Both accounts keep their password, lists, places and reviews, and sign in once more. Allow 15 minutes. The old site keeps working until step 4.

## 1. Host the new site

In Vercel, import `drakeg/stopover` and set **Root Directory** to `web`. Add one setting, for **Production only**:

| Name | Value |
|---|---|
| `DATABASE_URL` | Supabase dashboard → **Connect** → *Transaction pooler*, with your database password, plus `?sslmode=no-verify` at the end |

Deploy. `/api/health` answers with an error and the server log says "this database still uses Supabase Auth". That is the safety catch: nothing has changed yet.

## 2. Back up

Uses the *Session pooler* address (port 5432) from the same **Connect** screen. Needs Docker, or PostgreSQL 17's own tools.

```bash
read -rs URL   # paste the address, press Enter
docker run --rm -e URL="$URL" postgres:17 sh -c 'pg_dump "$URL" -Fc -n public -n private -n auth' > stopover-before.dump
docker run --rm -i postgres:17 pg_restore -l < stopover-before.dump | grep -c 'TABLE DATA'   # more than 20
```

Keep the file private: it holds everyone's data and password hashes. It doesn't include Vault secrets, which the change leaves alone.

## 3. Convert

Add `CONVERT_SUPABASE_AUTH` = `yes` (Production only) in Vercel, redeploy, and open `/api/health`. The first request does the whole conversion in one transaction: it either finishes and answers `{"ok":true}`, or changes nothing and the log says why. Then remove the setting.

Sign in with your usual password and check your places.

## 4. Send people to the new address

On GitHub: **Settings → Secrets and variables → Actions → Variables**, add `SITE_URL` with the new address, then run the **Forward the old address** workflow. Old links, invites included, now land on the new site.

On each phone, add the new site to the Home Screen and turn on *Alerts on this device* again. Browsers tie both to the address.

Optional: set `SMTP_URL`, `MAIL_FROM` and `APP_URL` so forgotten passwords can be reset by email. Set `STADIA_API_KEY` if you use it.

## 5. Clean up, once you're happy

Delete the four Edge Functions in the Supabase dashboard. `auth.users` still holds the old copies of the accounts; delete those rows when you no longer want a way back.

## Going back

Anything saved since step 3 is lost. Remove `DATABASE_URL` from Vercel first, so the new site can't convert again.

```bash
docker run --rm -e URL="$URL" postgres:17 psql "$URL" -v ON_ERROR_STOP=1 -c 'drop schema public, private, app_auth cascade; create schema public; create schema private'
docker run --rm -i -e URL="$URL" postgres:17 sh -c 'pg_restore -d "$URL" --exit-on-error --single-transaction -n public -n private' < stopover-before.dump
docker run --rm -i -e URL="$URL" postgres:17 psql "$URL" -v ON_ERROR_STOP=1 < web/db/after-rollback.sql
```

Then redeploy the commit before this change to GitHub Pages.
