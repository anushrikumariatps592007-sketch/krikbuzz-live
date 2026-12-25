// Web Crypto password hashing (PBKDF2-SHA256) and HMAC-SHA256 JWT helpers.
// Constant-time comparison used for both password hashes and JWT signatures.

const enc = new TextEncoder();
const dec = new TextDecoder();
const PBKDF2_ITERS = 100_000;
const SESSION_TTL_SEC = 1800; // 30 minutes (matches Phase 4/6 contract)
export const SESSION_COOKIE = "kb_session";

function toBase64Url(bytes) {
  let bin = "";
  for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
  return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function fromBase64Url(str) {
  const padded = str.replace(/-/g, "+").replace(/_/g, "/") + "===".slice((str.length + 3) % 4);
  const bin = atob(padded);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

export function timingSafeEqual(a, b) {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a[i] ^ b[i];
  return diff === 0;
}

export async function hashPassword(password) {
  const salt = new Uint8Array(16);
  crypto.getRandomValues(salt);
  const key = await crypto.subtle.importKey("raw", enc.encode(password), "PBKDF2", false, ["deriveBits"]);
  const bits = await crypto.subtle.deriveBits(
    { name: "PBKDF2", salt, iterations: PBKDF2_ITERS, hash: "SHA-256" },
    key,
    256
  );
  return `pbkdf2$${PBKDF2_ITERS}$${toBase64Url(salt)}$${toBase64Url(new Uint8Array(bits))}`;
}

export async function verifyPassword(password, stored) {
  if (typeof stored !== "string") return false;
  const parts = stored.split("$");
  if (parts.length !== 4 || parts[0] !== "pbkdf2") return false;
  const iters = Number(parts[1]);
  if (!Number.isSafeInteger(iters) || iters < 10_000 || iters > 500_000) return false;
  const salt = fromBase64Url(parts[2]);
  const expected = fromBase64Url(parts[3]);
  const key = await crypto.subtle.importKey("raw", enc.encode(password), "PBKDF2", false, ["deriveBits"]);
  const bits = await crypto.subtle.deriveBits(
    { name: "PBKDF2", salt, iterations: iters, hash: "SHA-256" },
    key,
    256
  );
  return timingSafeEqual(new Uint8Array(bits), expected);
}

async function importHmacKey(secret) {
  if (!secret || enc.encode(secret).length < 32) {
    throw Error("JWT_SECRET must be at least 32 bytes");
  }
  return crypto.subtle.importKey("raw", enc.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, [
    "sign",
    "verify"
  ]);
}

export function generateResetToken() {
  const bytes = new Uint8Array(32);
  crypto.getRandomValues(bytes);
  return toBase64Url(bytes);
}

export async function sha256Hex(str) {
  const digest = await crypto.subtle.digest("SHA-256", enc.encode(str));
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

export async function signJwt(user, env) {
  const now = Math.floor(Date.now() / 1000);
  const header = toBase64Url(enc.encode(JSON.stringify({ alg: "HS256", typ: "JWT" })));
  const payload = toBase64Url(
    enc.encode(
      JSON.stringify({
        sub: user.id,
        role: user.role,
        tv: Number(user.token_version || 1),
        iss: env.JWT_ISSUER || "krikbuzz",
        aud: env.JWT_AUDIENCE || "krikbuzz-web",
        iat: now,
        exp: now + SESSION_TTL_SEC
      })
    )
  );
  const key = await importHmacKey(env.JWT_SECRET);
  const sig = await crypto.subtle.sign("HMAC", key, enc.encode(`${header}.${payload}`));
  return `${header}.${payload}.${toBase64Url(new Uint8Array(sig))}`;
}

export async function verifyJwt(token, env) {
  try {
    if (typeof token !== "string") return null;
    const parts = token.split(".");
    if (parts.length !== 3) return null;
    const [header, payload, sigB64] = parts;
    const key = await importHmacKey(env.JWT_SECRET);
    const ok = await crypto.subtle.verify(
      "HMAC",
      key,
      fromBase64Url(sigB64),
      enc.encode(`${header}.${payload}`)
    );
    if (!ok) return null;
    const claims = JSON.parse(dec.decode(fromBase64Url(payload)));
    const now = Math.floor(Date.now() / 1000);
    if (
      !claims?.sub ||
      claims.iss !== (env.JWT_ISSUER || "krikbuzz") ||
      claims.aud !== (env.JWT_AUDIENCE || "krikbuzz-web") ||
      !Number.isFinite(claims.exp) ||
      claims.exp <= now
    ) {
      return null;
    }
    return claims;
  } catch {
    return null;
  }
}

export function extractBearer(request) {
  const auth = request.headers.get("Authorization") || "";
  if (!auth.startsWith("Bearer ")) return null;
  const tok = auth.slice(7).trim();
  return tok || null;
}

export function parseCookie(request, name) {
  const header = request.headers.get("Cookie") || "";
  for (const part of header.split(";")) {
    const idx = part.indexOf("=");
    if (idx === -1) continue;
    const k = part.slice(0, idx).trim();
    if (k === name) return decodeURIComponent(part.slice(idx + 1).trim());
  }
  return null;
}

export function sessionCookieHeader(token, isHttps) {
  const attrs = [
    `${SESSION_COOKIE}=${encodeURIComponent(token)}`,
    "Path=/api/auth",
    "HttpOnly",
    "SameSite=Strict",
    `Max-Age=${SESSION_TTL_SEC}`
  ];
  if (isHttps) attrs.push("Secure");
  return attrs.join("; ");
}

export function clearSessionCookieHeader(isHttps) {
  const attrs = [`${SESSION_COOKIE}=`, "Path=/api/auth", "HttpOnly", "SameSite=Strict", "Max-Age=0"];
  if (isHttps) attrs.push("Secure");
  return attrs.join("; ");
}

export const publicUser = (row) => ({
  id: row.id,
  email: row.email,
  name: row.name,
  role: row.role
});
