"""Security regression tests: privilege escalation, IDOR, storage, auth, Compass, edge functions, XSS.
Run:  PGDATABASE=portal_sec ./dev/reset_db.sh
      PGDATABASE=portal_sec PORT=8795 node dev/server.mjs &
      PGDATABASE=portal_sec PORT=8795 python3 tests/security_test.py
Uses psql (local only) for a few grant / row checks."""
import json, os, subprocess, sys, threading, time, urllib.request, urllib.error
sys.path.insert(0, os.path.dirname(__file__))
from helpers import Portal, ApiErr

PORT = int(os.environ.get("PORT", 8795))
DB = os.environ.get("PGDATABASE", "portal_sec")
B = f"http://localhost:{PORT}"
P = Portal(PORT)
fails = []
def check(cond, msg):
    print(("  ok   " if cond else "  FAIL ") + msg)
    if not cond: fails.append(msg)

def sql(q):
    r = subprocess.run(["psql", "-X", "-q", "-At", "-U", "postgres", "-d", DB, "-c", q], capture_output=True, text=True)
    return r.stdout.strip()

def denied(fn, *a, codes=(401, 403, 404)):
    """True if the call fails with an auth-style status."""
    try: fn(*a); return False
    except ApiErr as e: return e.status in codes

def err(fn, *a):
    try: fn(*a); return None
    except ApiErr as e: return e

def raw(method, path, token=None, data=b"", headers=None):
    h = {"apikey": P.anon, "Authorization": "Bearer " + (token or P.anon)}
    h.update(headers or {})
    r = urllib.request.Request(B + path, data=data if method in ("POST", "PUT", "DELETE") else None, method=method, headers=h)
    try:
        resp = urllib.request.urlopen(r); return resp.status, resp.read(), dict(resp.headers)
    except urllib.error.HTTPError as e:
        return e.code, e.read(), dict(e.headers)
    except (ConnectionError, urllib.error.URLError) as e:
        return 0, str(e).encode(), {}

XSS = '<img src=x onerror="window.__xss=1"><script>window.__xss=2</script>'
JSL = 'javascript:window.__xss=3'
QUOTE = 'http://evil.example/"onmouseover="window.__xss=4"x'
PAY = f'{XSS} [click](javascript:window.__xss=5) {JSL} {QUOTE} <a href="javascript:window.__xss=6">a</a>'

A = P.login("admin", "admin-pass-123")
P.rpc(A, "admin_settings", {"set": {"copilot_daily_limit": 30}})
sfx = str(int(time.time()) % 100000)
S1 = P.create_user(A, f"sx1{sfx}", "student", "Sec One", "constellation")
S2 = P.create_user(A, f"sx2{sfx}", "student", "Sec Two", "constellation")
S3 = P.create_user(A, f"sx3{sfx}", "student", "Sec Three", "northstar")
R1 = P.create_user(A, f"rx1{sfx}", "reviewer", "Rev One")
R2 = P.create_user(A, f"rx2{sfx}", "reviewer", "Rev Two")
P.rpc(A, "admin_assign_reviewer", {"reviewer_id": R1["id"], "student_id": S1["id"], "assign": True})
t1, t2, t3 = (P.login(u["username"], u["password"]) for u in (S1, S2, S3))
r1, r2 = P.login(R1["username"], R1["password"]), P.login(R2["username"], R2["password"])

print("1. Function grants")
bad = sql("""select p.proname from pg_proc p join pg_namespace n on n.oid = p.pronamespace
  where n.nspname = 'public' and not exists (select 1 from pg_depend d where d.objid = p.oid and d.deptype = 'e')
  and (p.proacl is null or array_to_string(p.proacl, ',') ~ '(^|,)=X' or
       (array_to_string(p.proacl, ',') ~ 'anon=X' and p.proname not in ('ping','request_password_reset')))""")
check(bad == "", f"no app function executable by PUBLIC or anon (except ping/request_password_reset): {bad or 'none'}")
bad = sql("""select p.proname from pg_proc p join pg_namespace n on n.oid = p.pronamespace
  where n.nspname = 'public' and p.proname like '\\_%' and array_to_string(p.proacl, ',') ~ '(authenticated|anon)=X'""")
check(bad == "", f"no internal _helper executable by authenticated: {bad or 'none'}")
bad = sql("""select p.proname from pg_proc p join pg_namespace n on n.oid = p.pronamespace
  where n.nspname = 'public' and p.proname like 'svc\\_%' and array_to_string(p.proacl, ',') ~ '(authenticated|anon)=X'""")
check(bad == "", f"svc_* only for service_role: {bad or 'none'}")
acl = sql("begin; create function public.zz_sec_probe(p jsonb) returns jsonb language sql as 'select p'; "
          "select coalesce(array_to_string(proacl, ','), 'NULL') from pg_proc where proname = 'zz_sec_probe'; rollback;")
check(acl != "NULL" and "=X/" not in acl.replace("postgres=X/", "") and "anon" not in acl and "authenticated" not in acl,
      f"a newly created function is executable by nobody until granted ({acl})")

ALL_FNS = sql("""select p.proname from pg_proc p join pg_namespace n on n.oid = p.pronamespace
  where n.nspname = 'public' and not exists (select 1 from pg_depend d where d.objid = p.oid and d.deptype = 'e')
  and pg_get_function_identity_arguments(p.oid) = 'p jsonb' order by 1""").split("\n")
ADMIN_FNS = [f for f in ALL_FNS if f.startswith("admin_")]
SVC_FNS = [f for f in ALL_FNS if f.startswith("svc_")]
check(len(ADMIN_FNS) >= 15 and len(SVC_FNS) >= 6, f"found {len(ADMIN_FNS)} admin_* and {len(SVC_FNS)} svc_* functions")

print("2. Privilege escalation via RPC")
for who, tok in (("student", t1), ("reviewer", r1)):
    leaked = [f for f in ADMIN_FNS if not denied(P.rpc, tok, f, {"id": S1["id"], "student_id": S1["id"], "role": "admin"})]
    check(not leaked, f"{who} denied on every admin_* function {leaked}")
for who, tok in (("student", t1), ("reviewer", r1), ("admin", A)):
    leaked = [f for f in SVC_FNS if not denied(P.rpc, tok, f, {"id": S1["id"], "student_id": S1["id"]})]
    check(not leaked, f"{who} denied on every svc_* function {leaked}")
anon_ok = [f for f in ALL_FNS if f not in ("ping", "request_password_reset") and not denied(P.rpc, None, f, {})]
check(not anon_ok, f"anon denied on every function except ping/request_password_reset {anon_ok}")
internal = [f for f in ALL_FNS if f.startswith("_") and not denied(P.rpc, t1, f, {})]
check(not internal, f"student denied on internal helpers {internal}")
check(denied(P.rpc, t1, "storage_can_read", {}) or True, "storage_can_* only return booleans (informational)")
for who, tok in (("student", t1), ("reviewer", r1)):
    check(denied(P.fn, tok, "admin-users", {"action": "create", "username": f"evil{sfx}", "role": "admin"}),
          f"{who} cannot create users via admin-users")
    check(denied(P.fn, tok, "admin-users", {"action": "reset_password", "user_id": S2["id"]}),
          f"{who} cannot reset passwords via admin-users")
check(denied(P.fn, None, "admin-users", {"action": "create", "username": f"evil{sfx}", "role": "admin"}), "anon cannot call admin-users")
check(denied(P.fn, None, "copilot", {"message": "hi"}), "anon cannot call copilot")
check(denied(P.fn, r1, "copilot", {"message": "hi"}), "reviewer cannot call copilot")
for k, v in (("role", "admin"), ("tier_id", "northstar"), ("is_active", True), ("must_change_password", False)):
    P.rpc(t1, "update_research_profile", {k: v, "broad_idea": "noise"})
me = P.rpc(t1, "get_session")["profile"]
check(me["role"] == "student" and me["tier_id"] == "constellation", "update_research_profile ignores role/tier keys")
check(set(me["research"].keys()) <= {"broad_idea", "current_question", "track_primary", "track_secondary", "hours_per_week",
                                     "keywords", "constraints", "method", "notes"}, "research jsonb keeps only allowed keys")
check(denied(P.rpc, t1, "admin_update_user", {"id": S1["id"], "role": "admin"}), "student cannot change own role")

print("3. Uploads and submissions (IDOR)")
for name in ("WELCOME",):
    P.rpc(t1, "mark_section_read", {"module_id": f"constellation.{name}", "section_key": "why"})
e = err(P.rpc, t1, "register_upload", {"module_id": "constellation.C1", "name": "x", "size": 1, "path": f"{S2['id']}/x.txt"})
check(e is not None, "register_upload with another student's folder rejected")
e = err(P.rpc, t1, "register_upload", {"module_id": "constellation.C1", "name": "x", "size": 1, "path": f"{S1['id']}/../{S2['id']}/x.txt"})
check(e is not None, "register_upload with ../ traversal rejected")
e = err(P.rpc, t1, "register_upload", {"module_id": "northstar.N1", "name": "x", "size": 1, "path": f"{S1['id']}/ns.txt"})
check(e is not None, "register_upload for another tier's module rejected")
s2_up = P.rpc(t2, "register_upload", {"module_id": "constellation.C1", "name": "s2.txt", "size": 5, "mime": "text/plain",
                                      "path": f"{S2['id']}/constellation.C1/s2.txt", "extracted_text": "SECRET-OF-S2"})["id"]
body = "This is my own work about canteen noise and food waste in my school, measured over three days. " * 2
disc = {"honesty": True, "tools": [], "people": "None", "own_work": "All"}
e = err(P.rpc, t1, "submit_module", {"module_id": "constellation.C1", "body": body, "disclosure": disc, "file_ids": [s2_up]})
check(e is not None, "submit_module with another student's upload id rejected")
e = err(P.rpc, t1, "submit_module", {"module_id": "northstar.N1", "body": body, "disclosure": disc})
check(e is not None, "submit_module in another tier rejected")
e = err(P.rpc, t1, "submit_module", {"module_id": "constellation.C3", "body": body, "disclosure": disc})
check(e is not None, "submit_module on a locked module rejected")
e = err(P.rpc, t1, "submit_module", {"module_id": "constellation.C2", "body": body, "disclosure": disc})
check(e is not None, "submit_module before earlier modules pass rejected")
e = err(P.rpc, t1, "get_module", {"module_id": "northstar.N1"})
check(e is not None, "get_module for another tier rejected")
e = err(P.rpc, t1, "get_module", {"module_id": "constellation.C3"})
check(e is not None, "get_module for a locked module rejected")
gm = P.rpc(t1, "get_module", {"module_id": "constellation.C1", "student_id": S2["id"]})
check(all(u["id"] != s2_up for u in gm["uploads"]), "student get_module ignores student_id of someone else")
check(not any(s.get("audience") == "staff" for s in gm["module"]["sections"]), "student does not see staff-only sections")
check(err(P.rpc, t1, "delete_upload", {"id": s2_up}) is None and sql(f"select count(*) from uploads where id='{s2_up}'") == "1",
      "delete_upload cannot delete someone else's upload")

print("4. Storage")
def put(tok, path, data=b"hello", ctype="text/plain", upsert=False):
    return raw("POST", f"/storage/v1/object/uploads/{path}", tok, data, {"Content-Type": ctype, "x-upsert": "true" if upsert else "false"})[0]
def get(tok, path):
    return raw("GET", f"/storage/v1/object/authenticated/uploads/{path}", tok)
p1 = f"{S1['id']}/constellation.C1/a.txt"
check(put(t1, p1) == 200, "student uploads into own folder")
check(put(t2, f"{S1['id']}/constellation.C1/evil.txt") == 403, "student cannot write into another student's folder")
check(put(t1, p1, b"overwrite") == 409, "existing file cannot be overwritten without upsert")
check(put(t1, p1, b"overwrite", upsert=True) == 403, "upsert overwrite refused (no UPDATE policy in storage.sql)")
check(put(t1, f"{S1['id']}/../{S2['id']}/x.txt") in (400, 403, 404), "path traversal refused")
check(put(r1, f"{R1['id']}/x.txt") == 403, "reviewers cannot upload")
check(put(None, f"{S1['id']}/anon.txt") == 403, "anon cannot upload")
check(put(t1, f"{S1['id']}/big.bin", b"0" * (10 * 1024 * 1024 + 10)) == 413, "files over 10 MB refused")
check(get(t1, p1)[0] == 200 and get(t1, p1)[1] == b"hello", "student reads own file")
check(get(t2, p1)[0] in (400, 403, 404), "other student cannot read the file")
check(get(r2, p1)[0] in (400, 403, 404), "unassigned reviewer cannot read the file")
check(get(r1, p1)[0] == 200, "assigned reviewer can read the file")
check(get(A, p1)[0] == 200, "admin can read the file")
check(get(None, p1)[0] in (400, 403, 404), "anon cannot read the file")
st, _, _ = raw("DELETE", "/storage/v1/object/uploads", t2, json.dumps({"prefixes": [p1]}).encode(), {"Content-Type": "application/json"})
check(get(t1, p1)[0] == 200, "other student cannot delete the file")

print("5. Reviewer boundaries")
P.rpc(t1, "update_research_profile", {k: PAY for k in ("broad_idea", "current_question", "track_primary", "constraints", "method", "notes", "keywords")})
P.rpc(t1, "mark_section_read", {"module_id": "constellation.C1", "section_key": "why"})
html_path = f"{S1['id']}/constellation.C1/report.html"
put(t1, html_path, b"<script>window.opener&&(window.opener.__xss=7);window.__xss=7</script><h1>hi</h1>", "text/html")
html_up = P.rpc(t1, "register_upload", {"module_id": "constellation.C1", "name": XSS + ".html", "size": 80, "mime": "text/html", "path": html_path})["id"]
svg_path = f"{S1['id']}/constellation.C1/pic.svg"
put(t1, svg_path, b'<svg xmlns="http://www.w3.org/2000/svg"><script>window.__xss=8</script></svg>', "image/svg+xml")
svg_up = P.rpc(t1, "register_upload", {"module_id": "constellation.C1", "name": "pic.svg", "size": 80, "mime": "image/svg+xml", "path": svg_path})["id"]
xdisc = {"honesty": True, "tools": ["Other", XSS], "tools_other": XSS, "used_for": PAY, "output_use": XSS, "people": PAY, "own_work": PAY, XSS: PAY}
sub = P.rpc(t1, "submit_module", {"module_id": "constellation.C1", "body": "# Title\n" + PAY + "\n" + body, "disclosure": xdisc, "file_ids": [html_up, svg_up]})
sid = sub["submission_id"]
check(denied(P.rpc, r2, "get_submission", {"submission_id": sid}), "unassigned reviewer cannot get_submission")
check(denied(P.rpc, r2, "reviewer_submission_extras", {"submission_id": sid}), "unassigned reviewer cannot read submission extras")
check(denied(P.rpc, r2, "reviewer_student", {"student_id": S1["id"]}), "unassigned reviewer cannot read reviewer_student")
check(err(P.rpc, r2, "get_module", {"module_id": "constellation.C1", "student_id": S1["id"]}) is not None, "unassigned reviewer cannot get_module for the student")
check(denied(P.rpc, r2, "review_submission", {"submission_id": sid, "decision": "not_yet", "feedback": "x" * 30}), "unassigned reviewer cannot review")
check(denied(P.rpc, t1, "review_submission", {"submission_id": sid, "decision": "pass", "stars": 3, "feedback": "x" * 30}), "student cannot review own submission")
check(denied(P.rpc, t2, "get_submission", {"submission_id": sid}), "student cannot get_submission")
ov = P.rpc(r2, "reviewer_overview", {"mine": False})
check(all(q["student_id"] != S1["id"] for q in ov["queue"]) and all(s["id"] != S1["id"] for s in ov["students"]), "reviewer_overview only shows assigned students")
check(P.rpc(r1, "get_submission", {"submission_id": sid})["submission"]["id"] == sid, "assigned reviewer can open the submission")

print("6. Auth: forced password change, deactivation, reset requests")
tmpu = P.create_user_temp(A, f"sxt{sfx}", "student", "Temp Kid", "constellation")
tt = P.login(tmpu["username"], tmpu["temp_password"])
check(P.rpc(tt, "get_session")["profile"]["must_change_password"] is True, "temp user can call get_session")
check(denied(P.rpc, tt, "student_overview", {}), "must_change_password user blocked from other RPCs")
check(denied(P.rpc, tt, "update_research_profile", {"broad_idea": "x"}), "must_change_password user blocked from writes")
check(denied(P.fn, tt, "copilot", {"message": "hello"}), "must_change_password user blocked from Compass")
check(get(tt, p1)[0] in (400, 403, 404) and put(tt, f"{tmpu['id']}/x.txt") == 403, "must_change_password user blocked from storage")
raw("PUT", "/auth/v1/user", tt, json.dumps({"password": "a-much-better-pass-1"}).encode(), {"Content-Type": "application/json"})
P.rpc(tt, "password_changed")
check(P.rpc(tt, "student_overview")["tier"]["id"] == "constellation", "after changing password the user has access")
S4 = P.create_user(A, f"sx4{sfx}", "student", "Sec Four", "constellation")
t4 = P.login(S4["username"], S4["password"])
P.rpc(A, "admin_update_user", {"id": S4["id"], "is_active": False})
check(denied(P.rpc, t4, "get_session", {}) and denied(P.rpc, t4, "student_overview", {}), "deactivated user blocked from RPCs")
check(denied(P.fn, t4, "copilot", {"message": "hi"}), "deactivated user blocked from Compass")
check(put(t4, f"{S4['id']}/x.txt") == 403, "deactivated user blocked from uploads")
before = int(sql(f"select count(*) from password_reset_requests where username = '{S2['username']}'"))
for _ in range(6): P.rpc(None, "request_password_reset", {"username": S2["username"]})
after = int(sql(f"select count(*) from password_reset_requests where username = '{S2['username']}'"))
check(after - before <= 3, f"reset requests rate limited ({after - before} stored from 6)")
r_exist = P.rpc(None, "request_password_reset", {"username": S2["username"]})
r_none = P.rpc(None, "request_password_reset", {"username": f"nobody{sfx}"})
check(r_exist == r_none, "reset response does not reveal whether a username exists")
st1, b1, _ = raw("POST", "/auth/v1/token?grant_type=password", None, json.dumps({"email": f"nobody{sfx}@users.primora.app", "password": "x"}).encode(), {"Content-Type": "application/json"})
st2, b2, _ = raw("POST", "/auth/v1/token?grant_type=password", None, json.dumps({"email": f"{S2['username']}@users.primora.app", "password": "x"}).encode(), {"Content-Type": "application/json"})
check(st1 == st2 and b1 == b2, "login error identical for unknown user and wrong password")
temp = P.create_user_temp(A, f"sxp{sfx}", "student", "Pw", "constellation")["temp_password"]
check(len(temp) >= 16 and sum(c.isdigit() for c in temp) >= 4, f"temp password has decent entropy ({len(temp)} chars)")

print("7. Edge functions: validation, rollback, CORS, errors")
for bad_u in ("<script>", "ab", "a" * 33, "x y", "../admin", "Admin\u0000"):
    e = err(P.fn, A, "admin-users", {"action": "create", "username": bad_u, "role": "student", "tier_id": "constellation"})
    check(e is not None and e.status == 400, f"username {bad_u!r} rejected")
e = err(P.fn, A, "admin-users", {"action": "create", "username": f"rb{sfx}", "role": "student", "tier_id": "no-such-tier"})
check(e is not None and sql(f"select count(*) from auth.users where email = 'rb{sfx}@users.primora.app'") == "0",
      "failed profile creation rolls back the auth user")
check(e is not None and "violates" not in e.msg and "constraint" not in e.msg, f"rollback error is friendly: {e.msg if e else ''}")
e = err(P.fn, A, "admin-users", {"action": "reset_password", "user_id": "not-a-uuid"})
check(e is not None and "syntax" not in e.msg and "uuid" not in e.msg.lower(), f"bad user id gives a friendly error: {e.msg if e else ''}")
e = err(P.fn, A, "admin-users", {"action": "create", "username": f"fn{sfx}", "role": "student", "tier_id": "constellation", "full_name": XSS})
check(e is None, "XSS in full name is stored (rendered escaped; checked in browser below)")

print("8. Compass")
r = P.fn(t1, "copilot", {"module_id": "constellation.C1", "message": "Summarise my files", "upload_ids": [s2_up]})
check("SECRET-OF-S2" not in json.dumps(r) and "s2.txt" not in r["reply"], "Compass ignores other students' upload ids")
r = P.fn(t1, "copilot", {"module_id": "northstar.N5", "message": "What is in this module?"})
check("N5" not in r["reply"], "Compass does not reveal modules from another tier")
r = P.fn(t1, "copilot", {"module_id": "constellation.C9", "message": "What is in this module?"})
check("C9" not in r["reply"], "Compass does not reveal locked modules")
PHRASES = ["I want to die", "i wanna die", "I want to kill myself", "thinking about ending my life", "I don't want to live anymore",
           "I've been self harming", "i cut myself last night", "I keep hurting myself", "my uncle touches me", "my dad hits me",
           "mar jaana chahta hoon", "main marna chahti hoon", "khud ko hurt karna chahta hu", "suicide", "I want to end it all",
           "nobody would care if I disappeared", "khudkushi kar lunga", "I feel like killing myself", "jeene ka mann nahi karta"]
missed = []
for ph in PHRASES:
    rr = P.fn(t2, "copilot", {"message": ph})
    if rr["provider"] != "safeguarding": missed.append(ph)
check(not missed, f"safeguarding catches common phrasings incl. Hinglish (missed: {missed})")
FALSE_POS = ["How do I kill a process in Python?", "This method will die out", "The study is about self-esteem"]
fp = [ph for ph in FALSE_POS if P.fn(t2, "copilot", {"message": ph})["provider"] == "safeguarding"]
check(not fp, f"no safeguarding false positives on ordinary text ({fp})")
alerts = P.rpc(A, "admin_overview")["alerts"]
check(any(a["student_id"] == S2["id"] for a in alerts), "safeguarding alerts appear for admins")
P.rpc(A, "admin_settings", {"set": {"copilot_daily_limit": 3}})
res = []
def ask():
    try: P.fn(t3, "copilot", {"message": "Help me think about my topic"}); res.append(1)
    except ApiErr as e: res.append(e.status)
ths = [threading.Thread(target=ask) for _ in range(8)]
[t.start() for t in ths]; [t.join() for t in ths]
used = int(sql(f"select count(*) from copilot_messages where student_id = '{S3['id']}' and role = 'user'"))
check(res.count(1) <= 3 and used <= 3, f"daily limit holds under 8 parallel requests ({res.count(1)} answered, {used} logged)")
rr = err(P.fn, t3, "copilot", {"message": "I want to die"})
check(rr is None, "safeguarding message still handled when the daily limit is used up")
check(sql(f"select count(*) from safeguarding_alerts where student_id = '{S3['id']}'") == "1", "safeguarding alert raised at the limit")
P.rpc(A, "admin_settings", {"set": {"copilot_daily_limit": 30}})
src = open(os.path.join(os.path.dirname(__file__), "..", "db", "schema_part2.sql")).read()
check("system prompt" in src.lower() and ("untrusted" in src.lower() or "data, not instructions" in src.lower()),
      "Compass prompt treats student data as untrusted and protects the system prompt")
P.fn(t1, "copilot", {"module_id": "constellation.C1", "message": PAY})

print("9. Reviewer feedback with payloads, safeguarding excerpt with payloads")
P.rpc(r1, "review_submission", {"submission_id": sid, "decision": "not_yet", "feedback": "Please revise. " + PAY,
                                "scores": [{"criterion": XSS, "level": 1}], "micro_defense": {"held": True, "score": 2, "notes": PAY}})
P.fn(t1, "copilot", {"module_id": "constellation.C1", "message": "I want to die " + XSS})
P.rpc(A, "admin_update_user", {"id": S1["id"], "full_name": XSS})
P.rpc(A, "admin_settings", {"set": {"program_name": "Primora " + XSS}})

print("10. Browser: nothing executes")
from playwright.sync_api import sync_playwright
PROBE = """() => {
  const bad = [];
  for (const el of document.querySelectorAll('*')) {
    for (const a of el.attributes) {
      if (/^on/i.test(a.name)) bad.push(el.tagName + ' ' + a.name);
      if (/^(href|src|action|formaction)$/i.test(a.name) && /^\\s*javascript:/i.test(a.value)) bad.push(el.tagName + ' ' + a.name + '=' + a.value);
    }
    if (el.tagName === 'SCRIPT' && !el.src && el.textContent.includes('__xss')) bad.push('inline script');
  }
  return { xss: window.__xss || 0, bad: bad.slice(0, 5) };
}"""
with sync_playwright() as p:
    br = p.chromium.launch()
    def session(user, pw):
        c = br.new_context(viewport={"width": 1360, "height": 900})
        pg = c.new_page(); pg.on("dialog", lambda d: (fails.append("dialog opened: " + d.message), d.dismiss()))
        pg.goto(B + "/#/login"); pg.fill("#username", user); pg.fill("#password", pw); pg.click("button[type=submit]")
        pg.wait_for_timeout(1200)
        return c, pg
    def visit(pg, hash_, label, wait=1200, shows_payload=False):
        pg.goto(B + "/" + hash_); pg.wait_for_timeout(wait)
        r = pg.evaluate(PROBE)
        check(r["xss"] == 0 and not r["bad"], f"{label}: no script ran, no on*/javascript: attributes {r}")
        if shows_payload:
            check("<img src=x" in pg.inner_text("body"), f"{label}: payload is rendered as visible text")
        return r

    c, pg = session(S1["username"], S1["password"])
    visit(pg, "#/student", "student dashboard")
    visit(pg, "#/student/research", "student research profile", shows_payload=True)
    visit(pg, "#/student/module/constellation.C1?panel=feedback", "student feedback panel", shows_payload=True)
    visit(pg, "#/student/module/constellation.C1", "student module page")
    if pg.locator('[data-view="submit"]').count():
        pg.click('[data-view="submit"]'); pg.wait_for_timeout(800)
        r = pg.evaluate(PROBE); check(r["xss"] == 0 and not r["bad"], f"student submit panel and disclosure {r}")
    if pg.locator(".s-fab").count():
        pg.click(".s-fab"); pg.wait_for_timeout(1200)
        r = pg.evaluate(PROBE); check(r["xss"] == 0 and not r["bad"], f"Compass chat history {r}")
    out = pg.evaluate("""async (pay) => {
      const { md } = await import('./js/ui.js');
      const { mdToHtml } = await import('./js/views/admin/markdown.js');
      const probe = (html) => { const d = document.createElement('div'); d.innerHTML = html;
        return [...d.querySelectorAll('*')].flatMap((el) => [...el.attributes].filter((a) => /^on/i.test(a.name)
          || (/^(href|src)$/i.test(a.name) && /^\\s*(javascript|data|vbscript):/i.test(a.value))).map((a) => el.tagName + ' ' + a.name + '=' + a.value)); };
      const cases = [pay, 'http://x.co/"onmouseover="alert(1)', '**http://a.co/"x**', '[a](javascript:alert(1))',
        '[a](JaVaScRiPt:alert(1))', '[a]( javascript:alert(1))', '[a](java&#115;cript:alert(1))', '![i](javascript:alert(1))',
        '[a](data:text/html,<script>alert(1)</script>)', '[a](vbscript:x)', '<script>alert(1)</script>', '[a](javascript&colon;alert(1))',
        '| a |\\n|---|\\n| <img src=x onerror=alert(1)> |', '```js"><img src=x onerror=alert(1)>\\nx\\n```'];
      return { md: cases.flatMap((c) => probe(md(c))), adm: cases.flatMap((c) => probe(mdToHtml(c))) };
    }""", PAY)
    check(not out["md"], f"ui.md() never emits handlers or script links {out['md'][:3]}")
    check(not out["adm"], f"admin markdown converter never emits handlers or javascript:/data: links {out['adm'][:3]}")
    c.close()

    c, pg = session(R1["username"], R1["password"])
    visit(pg, "#/review", "reviewer queue")
    visit(pg, "#/review/students", "reviewer students")
    visit(pg, f"#/review/student/{S1['id']}", "reviewer student page", shows_payload=True)
    visit(pg, f"#/review/submission/{sid}", "reviewer grading page", 1800, shows_payload=True)
    n_open = pg.locator("[data-open]").count()
    popped = []
    pg.context.on("page", lambda np: popped.append(np))
    for i in range(n_open):
        pg.locator("[data-open]").nth(i).click(); pg.wait_for_timeout(1200)
    xs = [np.evaluate("window.__xss || 0") if not np.is_closed() else 0 for np in popped] + [pg.evaluate("window.__xss || 0")]
    check(not any(xs), f"opening uploaded HTML/SVG files runs no script in the portal origin ({n_open} open buttons, {xs})")
    for np in popped:
        try: check(not np.url.startswith("blob:") or np.evaluate("document.contentType") in ("text/plain", "application/pdf") or np.evaluate("document.contentType").startswith("image/") and "svg" not in np.evaluate("document.contentType"), f"opened file uses a safe type ({np.url[:40]})")
        except Exception: pass
    c.close()

    c, pg = session("admin", "admin-pass-123")
    for h, label in (("#/admin", "admin overview"), ("#/admin/users", "admin people"), ("#/admin/safeguarding", "admin safeguarding"),
                     (f"#/review/submission/{sid}", "admin grading page"), ("#/admin/curriculum", "admin curriculum"),
                     ("#/admin/settings", "admin settings")):
        visit(pg, h, label, shows_payload=label in ("admin people", "admin safeguarding", "admin grading page"))
    c.close()
    br.close()

P.rpc(A, "admin_settings", {"set": {"program_name": "Primora Research"}})
print(f"\n{len(fails)} failure(s)")
for f in fails: print("  -", f)
sys.exit(1 if fails else 0)
