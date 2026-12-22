// Admin lock = one password (Pages secret ADMIN_PASSWORD). No user or session tables.
// Login gives an 'expiry.signature' cookie — the signing key is the password, so changing the password invalidates every cookie.
// SameSite=Strict, so requests from other sites carry no cookie (no CSRF token needed).
import {
  HttpError,
  getCookie,
  json,
  nowIso,
  readJson,
  safeEqual,
  sha256Hex,
  toHex,
} from "./shared.js";

const COOKIE = "kohee_admin";
const MAX_AGE_SEC = 30 * 86400;
// Password guessing limit without storing IPs: one settings row counts the failures. No route exposes settings
// but the notice, so the counter stays private.
const LOGIN_FAIL_KEY = "admin_login_failures";
const LOGIN_MAX_FAILURES = 20;
const LOGIN_WINDOW_MS = 10 * 60 * 1000;

async function sign(env, expiresAt) {
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(env.ADMIN_PASSWORD),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const mac = await crypto.subtle.sign(
    "HMAC",
    key,
    new TextEncoder().encode(String(expiresAt)),
  );
  return toHex(mac);
}

function cookieHeader(value, maxAge) {
  return `${COOKIE}=${value}; HttpOnly; Secure; SameSite=Strict; Path=/; Max-Age=${maxAge}`;
}

async function isAdmin(req, env) {
  if (!env.ADMIN_PASSWORD) return false;
  const [expiresAt, mac] = getCookie(req, COOKIE).split(".");
  if (!mac || Number(expiresAt) < Date.now() / 1000) return false;
  return safeEqual(mac, await sign(env, expiresAt));
}

export function adminOnly(handler) {
  return async (req, env) => {
    if (!(await isAdmin(req, env)))
      throw new HttpError(401, "Admin login required", "AUTH_REQUIRED");
    return handler(req, env);
  };
}

export async function adminLogin(req, env) {
  if (!env.ADMIN_PASSWORD)
    throw new HttpError(500, "ADMIN_PASSWORD is not configured");
  const { password } = await readJson(req);
  // This attempt is counted before anything is compared, in the same statement that reads the count:
  // a burst of parallel guesses cannot all compare before one is counted. Over the limit: 429 without
  // comparing, and the attempts inside a locked window count up without extending resetAt.
  const failures = await countLoginFailure(env);
  if (failures.count > LOGIN_MAX_FAILURES) {
    const minutes = Math.max(
      1,
      Math.ceil((failures.resetAt - Date.now()) / 60000),
    );
    throw new HttpError(
      429,
      `로그인 시도가 많습니다. ${minutes}분 뒤에 다시 시도해 주세요.`,
      "LOGIN_LOCKED",
    );
  }
  // Compare hashes — finishes in the same time even if lengths differ.
  const ok = safeEqual(
    await sha256Hex(String(password ?? "")),
    await sha256Hex(env.ADMIN_PASSWORD),
  );
  if (!ok) throw new HttpError(401, "Wrong password", "INVALID_CREDENTIALS");
  // A correct login clears the counter, so a later guessing spree starts from zero.
  await env.DB.prepare("DELETE FROM settings WHERE key = ?")
    .bind(LOGIN_FAIL_KEY)
    .run();
  const expiresAt = Math.floor(Date.now() / 1000) + MAX_AGE_SEC;
  return json({ ok: true }, 200, {
    headers: {
      "set-cookie": cookieHeader(
        `${expiresAt}.${await sign(env, expiresAt)}`,
        MAX_AGE_SEC,
      ),
    },
  });
}

// One statement: count this attempt up inside the window, or start a new window once resetAt passed, and
// RETURN the new count and resetAt. The count never depends on a read-then-write, so parallel guesses
// cannot slip past it, and a locked window is never extended by the attempts inside it.
async function countLoginFailure(env) {
  const now = Date.now();
  const resetAt = now + LOGIN_WINDOW_MS;
  const row = await env.DB.prepare(
    `INSERT INTO settings (key, value, updated_at)
     VALUES (?, json_object('count', 1, 'resetAt', ?), ?)
     ON CONFLICT(key) DO UPDATE SET
       value = CASE
         WHEN json_extract(settings.value, '$.resetAt') <= ?
           THEN json_object('count', 1, 'resetAt', ?)
         ELSE json_object(
           'count', json_extract(settings.value, '$.count') + 1,
           'resetAt', json_extract(settings.value, '$.resetAt')
         )
       END,
       updated_at = ?
     RETURNING
       json_extract(value, '$.count') AS "count",
       json_extract(value, '$.resetAt') AS "resetAt"`,
  )
    .bind(LOGIN_FAIL_KEY, resetAt, nowIso(), now, resetAt, nowIso())
    .first();
  return {
    count: Number(row?.count) || 0,
    resetAt: Number(row?.resetAt) || 0,
  };
}

export function adminLogout() {
  return json({ ok: true }, 200, {
    headers: { "set-cookie": cookieHeader("", 0) },
  });
}

export async function adminMe(req, env) {
  return json({ ok: true, admin: await isAdmin(req, env) });
}
