// Production deploy, run on the owner's Mac after merging to main: npm run deploy [-- --schema-applied]
// Uses the local `wrangler login` (no Cloudflare token in GitHub). The `live` tag marks what is deployed.
import { execFileSync } from "node:child_process";

const run = (cmd, args, opts = {}) =>
  execFileSync(cmd, args, { stdio: "inherit", ...opts });
const out = (...args) => execFileSync("git", args, { encoding: "utf8" }).trim();
const fail = (msg) => {
  console.error(`deploy stopped: ${msg}`);
  process.exit(1);
};

const SMOKE_TRIES = 4; // Functions can 404 for a minute after a Pages deploy
const SMOKE_WAIT_MS = 20000;

run("git", ["fetch", "origin", "main", "--tags", "--force"]);
if (out("rev-parse", "--abbrev-ref", "HEAD") !== "main") fail("not on main");
if (out("status", "--porcelain")) fail("working tree is not clean");
const head = out("rev-parse", "HEAD");
if (head !== out("rev-parse", "origin/main"))
  fail("main differs from origin/main (pull or push first)");

const prev = out("tag", "--list", "live")
  ? out("rev-parse", "live^{commit}")
  : "";
if (!prev)
  fail(
    "no `live` tag: create it at the commit that is deployed (git tag live <sha>)",
  );
const dbChanged = out("diff", "--name-only", prev, head)
  .split("\n")
  .some((f) => f.startsWith("migrations/") || f === "schema.sql");
if (dbChanged && !process.argv.includes("--schema-applied")) {
  fail(
    "migrations/ or schema.sql changed since `live`. Back up (npx --yes wrangler@4 d1 export kohee-list --remote --output <file>), " +
      "run `npm run migrate:apply`, then `npm run deploy -- --schema-applied`.",
  );
}

run("npm", ["ci"]);
run("npm", ["test"]);
run("npm", ["run", "format:check"]);
run("npm", ["run", "check:repo-safety"]);
run("npx", [
  "--yes",
  "wrangler@4",
  "pages",
  "deploy",
  "site",
  "--project-name",
  "kohee",
  "--branch",
  "main",
]);
// `live` = what is deployed, whether or not the smoke check passes
run("git", ["tag", "-f", "live", head]);
const problems = [];
try {
  run("git", ["push", "-f", "origin", "refs/tags/live"]);
} catch {
  problems.push(
    "pushing the `live` tag failed. Run: git push -f origin refs/tags/live (until then the remote tag is stale)",
  );
}

let smokeOk = false;
for (let i = 1; i <= SMOKE_TRIES && !smokeOk; i += 1) {
  try {
    run("npm", ["run", "smoke:check"]);
    smokeOk = true;
  } catch {
    if (i < SMOKE_TRIES) await new Promise((r) => setTimeout(r, SMOKE_WAIT_MS));
  }
}
if (!smokeOk)
  problems.push(
    `smoke check failed on the live site. Previous live commit: ${prev} (revert PR, then deploy again)`,
  );

if (problems.length)
  fail(`deployed ${head.slice(0, 7)}, but ${problems.join("; and ")}`);
console.log(`deployed ${head.slice(0, 7)} (was ${prev.slice(0, 7)}), smoke ok`);
