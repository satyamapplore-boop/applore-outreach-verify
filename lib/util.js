import crypto from "node:crypto";

export const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

export function baseUrl(req) {
  if (process.env.BASE_URL) return process.env.BASE_URL.replace(/\/$/, "");
  return `https://${req.headers["x-forwarded-host"] || req.headers.host}`;
}

export const googleConfigured = () => !!(process.env.GOOGLE_CLIENT_ID && process.env.GOOGLE_CLIENT_SECRET);

// ---- RPC to Postgres (Supabase PostgREST). Tables are not directly reachable; only SECURITY DEFINER functions that check tokens.
export async function rpc(fn, args) {
  const r = await fetch(`${process.env.SUPABASE_URL}/rest/v1/rpc/${fn}`, {
    method: "POST",
    headers: { apikey: process.env.SUPABASE_ANON_KEY, Authorization: `Bearer ${process.env.SUPABASE_ANON_KEY}`, "Content-Type": "application/json" },
    body: JSON.stringify(args),
  });
  const text = await r.text();
  if (!r.ok) throw new Error(`db ${fn} ${r.status}: ${text.slice(0, 200)}`);
  return text ? JSON.parse(text) : null;
}

// ---- signed state (CSRF + binds the OAuth round trip to one invite)
const sign = (data) => crypto.createHmac("sha256", process.env.STATE_SECRET).update(data).digest("base64url");
export function makeState(token) {
  const body = Buffer.from(JSON.stringify({ t: token, n: crypto.randomBytes(8).toString("hex"), e: Date.now() + 15 * 60 * 1000 })).toString("base64url");
  return `${body}.${sign(body)}`;
}
export function readState(state) {
  const [body, sig] = String(state || "").split(".");
  if (!body || !sig) return null;
  const good = sign(body);
  if (sig.length !== good.length || !crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(good))) return null;
  const o = JSON.parse(Buffer.from(body, "base64url").toString());
  return o.e > Date.now() ? o : null;
}

// ---- encryption of refresh tokens at rest (AES-256-GCM)
const key = () => crypto.createHash("sha256").update(process.env.TOKEN_KEY).digest();
export function encrypt(text) {
  const iv = crypto.randomBytes(12);
  const c = crypto.createCipheriv("aes-256-gcm", key(), iv);
  const enc = Buffer.concat([c.update(text, "utf8"), c.final()]);
  return Buffer.concat([iv, c.getAuthTag(), enc]).toString("base64");
}
export function decrypt(b64) {
  const b = Buffer.from(b64, "base64");
  const d = crypto.createDecipheriv("aes-256-gcm", key(), b.subarray(0, 12));
  d.setAuthTag(b.subarray(12, 28));
  return Buffer.concat([d.update(b.subarray(28)), d.final()]).toString("utf8");
}

export const SCOPES = ["openid", "email", "https://www.googleapis.com/auth/gmail.send", "https://www.googleapis.com/auth/gmail.readonly"];

export async function googleToken(params) {
  const r = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ client_id: process.env.GOOGLE_CLIENT_ID, client_secret: process.env.GOOGLE_CLIENT_SECRET, ...params }),
  });
  const j = await r.json();
  if (!r.ok) throw new Error(j.error_description || j.error || "token request failed");
  return j;
}

export const page = (title, body) => `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(title)}</title><style>
body{font:16px/1.5 system-ui,sans-serif;max-width:640px;margin:32px auto;padding:0 16px;color:#1a1a1a}
h1{font-size:22px}button{font:inherit;padding:10px 18px;border:0;border-radius:6px;background:#1a73e8;color:#fff;cursor:pointer}
button:disabled{background:#9bb}.box{background:#f5f7fa;border-radius:8px;padding:14px 16px;margin:16px 0}.ok{color:#0a7a2f}.bad{color:#b00020}
table{border-collapse:collapse;width:100%;font-size:13px}td,th{border:1px solid #ddd;padding:4px 6px;text-align:left}
</style></head><body>${body}</body></html>`;

export const send = (res, status, html, headers = {}) => {
  res.statusCode = status; res.setHeader("Content-Type", "text/html; charset=utf-8");
  for (const [k, v] of Object.entries(headers)) res.setHeader(k, v);
  res.end(html);
};
export const redirect = (res, url, headers = {}) => { res.statusCode = 303; res.setHeader("Location", url); for (const [k, v] of Object.entries(headers)) res.setHeader(k, v); res.end(); };
export async function readForm(req) {
  const chunks = []; for await (const c of req) chunks.push(c);
  return Object.fromEntries(new URLSearchParams(Buffer.concat(chunks).toString()));
}
export const cookie = (req, name) => (req.headers.cookie || "").split(/;\s*/).map((c) => c.split("=")).find(([k]) => k === name)?.[1];
