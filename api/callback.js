import { rpc, readState, baseUrl, googleToken, encrypt, redirect } from "../lib/util.js";

export default async function handler(req, res) {
  const url = new URL(req.url, "http://x");
  const st = readState(url.searchParams.get("state"));
  if (!st) { res.statusCode = 400; return res.end("Invalid or expired link. Please start again from your verification link."); }
  const back = (msg) => redirect(res, `/v/${st.t}?msg=${msg}`);
  const code = url.searchParams.get("code");
  if (!code) { await rpc("outreach_record_failure", { p_token: st.t, p_error: url.searchParams.get("error") || "denied" }).catch(() => {}); return back("denied"); }
  try {
    const tok = await googleToken({ code, grant_type: "authorization_code", redirect_uri: `${baseUrl(req)}/api/callback` });
    const pr = await fetch("https://gmail.googleapis.com/gmail/v1/users/me/profile", { headers: { Authorization: `Bearer ${tok.access_token}` } });
    if (!pr.ok) throw new Error("could not read Gmail profile (permission missing)");
    const email = String((await pr.json()).emailAddress || "").toLowerCase();
    if (!tok.refresh_token) throw new Error("no refresh token returned; remove app access and retry");
    const r = await rpc("outreach_record_connect", {
      p_token: st.t, p_verified_email: email, p_scopes: tok.scope || "", p_refresh_enc: encrypt(tok.refresh_token),
    });
    return back(r === "ok" ? "ok" : "mismatch");   // exact-match check happens in the database function
  } catch (e) {
    await rpc("outreach_record_failure", { p_token: st.t, p_error: String(e.message).slice(0, 200) }).catch(() => {});
    return back("error");
  }
}
