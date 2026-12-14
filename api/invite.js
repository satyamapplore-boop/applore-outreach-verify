import { esc, rpc, page, send, redirect, readForm, makeState, baseUrl, googleConfigured, SCOPES } from "../lib/util.js";

export default async function handler(req, res) {
  const url = new URL(req.url, "http://x");
  const token = url.searchParams.get("token") || "";
  let acct;
  try { acct = await rpc("outreach_get_invite", { p_token: token }); } catch { acct = null; }
  if (!acct) return send(res, 404, page("Invalid link", "<h1>This link is not valid</h1><p>Please ask for a new verification link.</p>"));

  if (req.method === "POST") {
    const f = await readForm(req);
    if (f.agree !== "yes") return redirect(res, `/v/${token}`);
    if (!googleConfigured()) return send(res, 503, page("Not ready", "<h1>Setup in progress</h1><p>Google sign-in is not configured yet. Please try again later.</p>"));
    const ip = (req.headers["x-forwarded-for"] || "").split(",")[0].trim();
    await rpc("outreach_record_consent", { p_token: token, p_ip: ip, p_ua: String(req.headers["user-agent"] || "").slice(0, 300) });
    const q = new URLSearchParams({
      client_id: process.env.GOOGLE_CLIENT_ID, redirect_uri: `${baseUrl(req)}/api/callback`, response_type: "code",
      scope: SCOPES.join(" "), access_type: "offline", prompt: "consent select_account", login_hint: acct.gmail, state: makeState(token),
    });
    return redirect(res, "https://accounts.google.com/o/oauth2/v2/auth?" + q);
  }

  const done = acct.ownership_verified_at;
  const msg = url.searchParams.get("msg");
  const note = msg === "mismatch" ? `<p class="bad"><b>Wrong Google account.</b> You signed in with a different account. Please sign in as <b>${esc(acct.gmail)}</b> only.</p>`
    : msg === "error" ? `<p class="bad">Something went wrong. Please try again.</p>`
    : msg === "denied" ? `<p class="bad">Permission was not granted. Please try again and allow access.</p>` : "";
  const body = done
    ? `<h1>Thank you, ${esc(acct.name)}</h1><p class="ok"><b>Verified.</b> Your mailbox ${esc(acct.gmail)} is connected. Nothing is sent from it until Applore explicitly activates it. You can close this page.</p>`
    : `<h1>Applore mailbox verification</h1><p>Hello ${esc(acct.name)},</p>
<p>Please confirm that you own and use this Gmail account:</p><div class="box"><b>${esc(acct.gmail)}</b></div>${note}
<p>By continuing you agree that Applore Technologies may use this mailbox to send business outreach emails <b>in your name</b> and read replies to those emails. Nothing is sent until Applore activates your mailbox. You can revoke access at any time at myaccount.google.com/permissions.</p>
<form method="post"><p><label><input type="checkbox" name="agree" value="yes" required> I own this mailbox and I agree.</label></p>
<button>Continue with Google</button></form>
<p style="font-size:13px;color:#666">Sign in with your own Google account on your own computer. Never share your password with anyone, including Applore.</p>`;
  send(res, 200, page("Applore mailbox verification", body));
}
