// Admin-only read of one connected mailbox: recent threads (default: inbox mail from others in the last 14 days).
import { rpc, decrypt, googleToken } from "../lib/util.js";

function json(res, status, obj) { res.statusCode = status; res.setHeader("Content-Type", "application/json"); res.end(JSON.stringify(obj)); }
const hdr = (p, n) => (p.headers || []).find((h) => h.name.toLowerCase() === n)?.value || "";
function text(part) {
  if (!part) return "";
  if (part.mimeType === "text/plain" && part.body?.data) return Buffer.from(part.body.data, "base64url").toString("utf8");
  for (const c of part.parts || []) { const t = text(c); if (t) return t; }
  return "";
}

export default async function handler(req, res) {
  if (req.method !== "POST") return json(res, 405, { error: "POST only" });
  const adm = req.headers["x-admin-token"] || "";
  let b = ""; for await (const c of req) b += c;
  let d; try { d = JSON.parse(b); } catch { return json(res, 400, { error: "bad json" }); }
  const id = Number(d.account_id);
  const q = String(d.q || "in:anywhere newer_than:14d -from:me -category:promotions -category:social").slice(0, 300);
  if (!id) return json(res, 400, { error: "invalid input" });
  try {
    const secret = await rpc("outreach_admin_secret", { p_admin: adm, p_id: id });
    if (!secret) return json(res, 404, { error: "mailbox not connected" });
    const tok = await googleToken({ refresh_token: decrypt(secret.refresh_token_enc), grant_type: "refresh_token" });
    const H = { Authorization: `Bearer ${tok.access_token}` };
    const l = await (await fetch(`https://gmail.googleapis.com/gmail/v1/users/me/threads?maxResults=25&q=${encodeURIComponent(q)}`, { headers: H })).json();
    const out = [];
    for (const t of l.threads || []) {
      const th = await (await fetch(`https://gmail.googleapis.com/gmail/v1/users/me/threads/${t.id}?format=full`, { headers: H })).json();
      out.push({ thread_id: t.id, messages: (th.messages || []).map((m) => ({
        id: m.id, from: hdr(m.payload, "from"), to: hdr(m.payload, "to"), cc: hdr(m.payload, "cc"), subject: hdr(m.payload, "subject"),
        date: new Date(Number(m.internalDate)).toISOString(), labels: m.labelIds, body: text(m.payload).slice(0, 1500) })) });
    }
    return json(res, 200, { mailbox: secret.gmail, threads: out });
  } catch (e) { return json(res, 502, { error: String(e.message || e).slice(0, 160) }); }
}
