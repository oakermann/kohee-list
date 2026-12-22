# KOHEE LIST — system source of truth

Cafe curation site. One address (https://kohee.pages.dev); one Cloudflare Pages project (`kohee`) serves
the screen (`site/`) and the API (`functions/api` → `server/`) together, bound directly to D1 (`kohee-list`).
No worker, accounts, sessions or IP collection (2026-10-21, migration 0011).

## Data

| Table           | What                                                   |
| --------------- | ------------------------------------------------------ |
| `cafes`         | public cafes, candidates and user reports in one table |
| `error_reports` | error reports and operator answers (same row)          |
| `settings`      | main notice, admin login failure counter               |

Cafe states:

- **public** = `status = 'approved' AND deleted_at IS NULL` — the only condition for showing on the site (`/api/data`)
- **candidate** = `status = 'candidate'` — admin entries, CSV, user reports (with `client_id`)
- **removed** = `deleted_at` set — discarded reports, unpublished cafes. Restoring returns the original state; only removed ones can be deleted for good
- Publishing needs coordinates (lat/lng) — coordinate 0 silently drops out of 'near me'

Listing rules (owner 2026-12-12):

- A cafe is listed at a **permanent** shop address only. Pop-up, irregular or temporary addresses are never listed:
  use the brand's permanent location (a regular department-store counter counts) or drop that address.
- Name, address and `naver_url` follow the shop's current Naver place. A shop that moved gets its new address,
  coordinates and nearest station; a shop closed on evidence is unpublished (`deleted_at` + reason), never deleted.
- The `top100` badge sits only on the branch the official World's 100 Best Coffee Shops page names (its listed
  address); if it names none, the flagship. The description states the list, year and rank.

Public responses never expose the ops memo, reporter token, report reason or status columns (`scripts/test-api.mjs` guards this).

## People

- **Users**: no login. Saved cafes live only in the browser (localStorage). Reports and error reports carry a random
  browser-made token (`client_id`); the same browser's 'saved / my reports' shows results and answers.
  Flooding is stopped by a site-wide daily cap (`SUBMIT_DAILY_CAP`) — reports only show once the admin publishes them anyway.
- **Admin**: one password (Pages secret `ADMIN_PASSWORD`). Login gives an `expiry.signature` cookie (HttpOnly, Secure,
  SameSite=Strict, signing key = password). Changing the password invalidates every cookie.
  Wrong passwords are counted in `settings` (key `admin_login_failures`, `{count, resetAt}` — no IPs): after 20 wrong
  passwords inside a 10-minute window every login attempt answers 429 with a Korean message until the window ends;
  a correct login clears the row. Logged-in cookies are not affected.
  `wrangler pages secret put ADMIN_PASSWORD --project-name kohee`

## Ops console (`/admin`)

Seven tabs; tapping a cafe row edits it. The top bar keeps 방문자 (Cloudflare Web Analytics), 메인 and 로그아웃.

- **새로 들어옴** — candidates (admin entries, CSV, user reports): [공개] [버리기], 신규 등록, and [한꺼번에 공개]: the candidates
  that already have coordinates, ticked in an in-page dialog, published through the same path as one publish
  (`/api/publish-many`), with each row's result shown.
- **확인 필요** — public cafes whose pin does not match Kakao (checked live, `/cafe-check` per cafe): [카카오 좌표로] moves the pin
  to the Kakao location, 카카오맵 link when the place was found.
- **공개 중** — public cafes: [내리기].
- **내린 것** — removed cafes: [되살리기] [완전 삭제].
- **오류 제보** — error reports with the answer box (the answer shows in the reporter's 'my reports').
- **공지** — the main notice.
- **CSV** — CSV import (new cafes only, as candidates).

Coordinates are filled from the address in the form (`/api/geocode`, admin only); changing the address clears them, and
the form requires coordinates before a new cafe is added (save stays disabled while a save runs, and a failed publish
is retried without adding again). Coordinates outside South Korea (lat 33–39, lng 124–132) are refused on save, and the
server refuses an edit that changes the address while keeping the stored coordinates.

Report intake (`/api/submit`): an address equal (spaces ignored) to a public or waiting cafe is refused (409 "이미 등록된 카페입니다").
The report is stored as typed, without coordinates — nothing is sent to Kakao from a report; the coordinates come from the
admin form's lookup. Reports stay candidates — nothing is published automatically.

Geocoding = `server/geocode.js`, the one place the provider lives (Kakao Local). The key is the Pages secret `KAKAO_REST_KEY`
(owner's Mac: `~/.config/secrets/kakao-rest-key`), sent only in the Authorization header. Used by the admin form's coordinate
lookup (`/api/geocode`) and the pin checks (`/cafe-check`, admin watch). Without it `/api/geocode` answers 503.

## Admin watch (owner's Mac)

`scripts/admin-watch.mjs`, launchd `com.oakermann.kohee-watch` daily 09:10, log `~/Library/Logs/kohee-watch.log`,
state `~/Library/Application Support/kohee-watch/` (outside the repo). Read-only: D1 SELECTs through wrangler and `/api/data`.

- New candidates (with names), reports and open error reports since the last run → one push through the Ohamma hub
  (`127.0.0.1:4096/notify`, as blueprint-check). User-typed text and `client_id` are never selected or pushed: reports and
  error reports are counts only.
- Health: every public cafe's range (lat = lng, outside South Korea, none); every cafe looked up on Kakao
  (listed place by name near the address, else the address) — farther than 100 m is flagged (11/18 measured on all 128:
  median 5 m, p95 24 m); not found on Kakao 2 runs in a row is flagged "closed?". Never unpublishes, only pushes.
- A finding or error is pushed once. `node scripts/admin-watch.mjs --dry-run` prints the push without saving state.
- Reinstall: `launchctl bootout gui/$(id -u)/com.oakermann.kohee-watch`, edit the plist, `launchctl bootstrap gui/$(id -u) ~/Library/LaunchAgents/com.oakermann.kohee-watch.plist`.
  The job runs the script from this working copy, so the checked-out branch must contain it.

CSV import = new cafes only, as candidates. Cafes with the same address (spaces ignored) are skipped, and if any row is invalid
nothing is inserted (batch). There is no path that edits existing cafes.

## Deploy

- PR and main: `.github/workflows/check.yml` — `npm test`, formatting, repo safety (no backups or DB files committed)
- After merging to main, on the owner's Mac: `npm run deploy` — checks main is clean and equals origin/main, tests, Pages deploy
  with the local `wrangler login`, `npm run smoke:check` (retried while Functions propagate), then moves the `live` tag.
  No Cloudflare token exists in GitHub.
- If `migrations/` or `schema.sql` changed since `live`, deploy refuses: back up (`npx --yes wrangler@4 d1 export kohee-list --remote --output <file>`) →
  `npm run migrate:list` → `npm run migrate:apply` → `npm run deploy -- --schema-applied`
- Revert: PR with `git revert -m 1 <merge sha>`, merge, deploy again. `live` is the commit currently deployed.
- Screen files are `Cache-Control: no-cache` (revalidated every time, 304 if unchanged) — do not bump `?v=`

## Local

```
npx wrangler d1 execute kohee-list --local --file <backup.sql>   # or --file schema.sql
npx wrangler d1 migrations apply kohee-list --local
npx wrangler pages dev site --binding ADMIN_PASSWORD=<anything>   # http://127.0.0.1:8788
SITE_URL=http://127.0.0.1:8788 npm run smoke:check
```
