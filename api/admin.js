import { esc, rpc, page, send, redirect, readForm, cookie, decrypt, googleToken, googleConfigured, baseUrl } from "../lib/util.js";

const flag = (v) => (v ? '<span class="ok">✔</span>' : "–");
const when = (t) => (t ? String(t).slice(0, 16).replace("T", " ") : "–");

async function sendTest(adm, id, to) {
  const secret = await rpc("outreach_admin_secret", { p_admin: adm, p_id: id });
  if (!secret || !secret.refresh_token_enc) throw new Error("mailbox not connected");
  const tok = await googleToken({ refresh_token: decrypt(secret.refresh_token_enc), grant_type: "refresh_token" });
  const raw = Buffer.from([`To: ${to}`, `From: ${secret.gmail}`, "Subject: Applore Outreach Engine: mailbox connection test", "Content-Type: text/plain; charset=utf-8", "",
    `Test message from ${secret.gmail}. If you can read this, the connection works.`].join("\r\n")).toString("base64url");
  const r = await fetch("https://gmail.googleapis.com/gmail/v1/users/me/messages/send", {
    method: "POST", headers: { Authorization: `Bearer ${tok.access_token}`, "Content-Type": "application/json" }, body: JSON.stringify({ raw }),
  });
  if (!r.ok) throw new Error(`Gmail send failed (${r.status})`);
}

export default async function handler(req, res) {
  const adm = cookie(req, "adm") ? decodeURIComponent(cookie(req, "adm")) : "";
  if (req.method === "POST") {
    const f = await readForm(req);
    if (f.action === "login") {
      const ok = await rpc("outreach_admin_ok", { p_admin: f.token || "" }).catch(() => false);
      return redirect(res, "/admin", ok ? { "Set-Cookie": `adm=${encodeURIComponent(f.token)}; HttpOnly; Secure; SameSite=Strict; Path=/; Max-Age=28800` } : {});
    }
    try {
      if (f.action === "test") {
        if (!/^[^@\s]+@applore\.in$/i.test(f.to || "")) throw new Error("test recipient must be an @applore.in address");
        let ok = true, err = null;
        try { await sendTest(adm, Number(f.id), f.to); } catch (e) { ok = false; err = e.message; }
        await rpc("outreach_admin_record_test", { p_admin: adm, p_id: Number(f.id), p_ok: ok, p_to: f.to, p_err: err });
      } else if (f.action === "activate" || f.action === "pause") {
        await rpc("outreach_admin_set_status", { p_admin: adm, p_id: Number(f.id), p_status: f.action === "activate" ? "active" : "paused" });
      }
    } catch (e) { return redirect(res, "/admin?err=" + encodeURIComponent(e.message.slice(0, 120))); }
    return redirect(res, "/admin");
  }

  let rows;
  try { rows = await rpc("outreach_admin_list", { p_admin: adm }); } catch { rows = null; }
  if (!rows) return send(res, 200, page("Admin", `<h1>Outreach admin</h1><form method="post"><input type="hidden" name="action" value="login"><p><input name="token" type="password" placeholder="Admin token" style="padding:8px;width:70%"> <button>Sign in</button></p></form>`));

  const err = new URL(req.url, "http://x").searchParams.get("err");
  const n = (fn) => rows.filter(fn).length;
  const summary = `<div class="box"><b>${rows.length}</b> accounts · consent <b>${n((r) => r.consent_at)}</b> · verified <b>${n((r) => r.ownership_verified_at)}</b> · connected <b>${n((r) => r.oauth_status === "connected")}</b> ·
    test passed <b>${n((r) => r.test_status === "passed")}</b> · active <b>${n((r) => r.status === "active")}</b> · pending verification <b>${n((r) => !r.ownership_verified_at)}</b></div>`;
  const tr = rows.map((r) => {
    let act = "–";
    if (r.oauth_status === "connected" && r.test_status !== "passed")
      act = `<form method="post"><input type="hidden" name="action" value="test"><input type="hidden" name="id" value="${r.id}"><input name="to" placeholder="you@applore.in" required size="16"><button>Send test</button></form>`;
    else if (r.test_status === "passed" && r.status !== "active")
      act = `<form method="post"><input type="hidden" name="action" value="activate"><input type="hidden" name="id" value="${r.id}"><button>Activate</button></form>`;
    else if (r.status === "active")
      act = `<form method="post"><input type="hidden" name="action" value="pause"><input type="hidden" name="id" value="${r.id}"><button>Pause</button></form>`;
    return `<tr><td>${esc(r.name)}</td><td>${esc(r.gmail)}</td><td>${esc(r.work_email)}</td><td>${flag(r.consent_at)}</td><td>${flag(r.ownership_verified_at)}<br>${when(r.ownership_verified_at)}</td>
      <td>${esc(r.oauth_status)}</td><td>${esc(r.test_status)}</td><td><b>${esc(r.status)}</b></td><td class="bad">${esc(r.last_error || "")}</td><td>${act}</td></tr>`;
  }).join("");
  const warn = googleConfigured() ? "" : `<p class="bad"><b>Google OAuth is not configured</b>: set GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET in Vercel, then redeploy. Redirect URI: ${esc(baseUrl(req))}/api/callback</p>`;
  send(res, 200, page("Admin", `<h1>Mailbox verification</h1>${warn}${err ? `<p class="bad">${esc(err)}</p>` : ""}${summary}
    <table><tr><th>Name<th>Gmail<th>Work email<th>Consent<th>Verified<th>OAuth<th>Test<th>Status<th>Last error<th>Action</tr>${tr}</table>`).replace("max-width:640px", "max-width:1200px"));
}
