import json, os, sys, time, datetime, urllib.request, urllib.error
BASE = "https://applore-outreach-verify.vercel.app"
tok = os.environ["ADMIN_TOKEN"]
items = json.load(open(sys.argv[1]))
now = datetime.datetime.utcnow()
if now.weekday() > 4 or not (6 <= now.hour < 13):
    print("outside UAE send window (Mon-Fri 06:00-13:00 UTC); nothing sent"); sys.exit(0)
sent = 0
for it in items:
    payload = {"account_id": it["account_id"], "to": it["to"], "cc": ["akshat.jain@applore.in", "satyam.applore@gmail.com"],
               "subject": it["subject"], "body": it["body"], "from_name": it["mailbox"], "first": True}
    req = urllib.request.Request(BASE + "/api/send", data=json.dumps(payload).encode(), method="POST",
                                 headers={"Content-Type": "application/json", "x-admin-token": tok})
    try:
        with urllib.request.urlopen(req, timeout=60) as r: raw = r.read().decode(); code = r.status
    except urllib.error.HTTPError as e: raw = e.read().decode(); code = e.code
    try: j = json.loads(raw)
    except Exception:
        print(it["seq"], it["mailbox"], "NON-JSON response (HTTP %s), stopping" % code); sys.exit(1)
    print(it["seq"], it["mailbox"], "OK" if j.get("ok") else "FAILED", j.get("message_id") or j.get("error"), flush=True)
    sent += bool(j.get("ok"))
    if now.hour >= 13: break
    time.sleep(75)
print("sent", sent, "of", len(items))
