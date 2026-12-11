# KOHEE LIST — working rules

Read `docs/KOHEE_MASTER_CONTEXT.md` first.

- Do not change the public condition (`approved AND deleted_at IS NULL`) or the public response columns — `scripts/test-api.mjs` guards them.
- Do not bring back accounts, sessions, IPs or cookie tracking. The only user identifier is the browser token (`client_id`).
- DB structure only via `migrations/`; production apply by hand on the Mac after a backup (`npm run migrate:list`, `npm run migrate:apply`). No automatic apply.
- Never commit backups, DB dumps or secrets (`npm run check:repo-safety`).
- Address → coordinates only through `server/geocode.js` `geocodeAddress` (the one provider switch). Never send `client_id` or report/error text anywhere.
- The daily admin watch (`scripts/admin-watch.mjs`) only reads; it never writes to the DB or the site.
- Deploy = after merging to main, run `npm run deploy` on the owner's Mac (wrangler login; tests, Pages deploy, smoke, moves the `live` tag). GitHub holds no Cloudflare token; Actions only test.
- Verify: `npm test`, `npm run format:check`, `git diff --check`. If the screen changed, run `wrangler pages dev` and click through it.
