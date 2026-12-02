"""End-to-end test of the reviewer area. Run with the server on port 8792 and database portal_reviewer:
    PGDATABASE=portal_reviewer PORT=8792 node dev/server.mjs &
    python3 tests/reviewer_test.py
"""
import json, os, re, subprocess, sys, time, urllib.request
sys.path.insert(0, os.path.dirname(__file__))
from helpers import Portal
from playwright.sync_api import sync_playwright, expect

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
PORT = int(os.environ.get("PORT", 8792)); DB = os.environ.get("PGDATABASE", "portal_reviewer"); B = f"http://localhost:{PORT}"
SHOTS = os.path.join(ROOT, "tests", "shots"); os.makedirs(SHOTS, exist_ok=True)
shot = lambda pg, name, full=True: pg.screenshot(path=os.path.join(SHOTS, f"reviewer_{name}.png"), full_page=full)

def psql(sql):
    return subprocess.run(["psql", "-U", "postgres", "-d", DB, "-At", "-c", sql], capture_output=True, text=True, check=True).stdout.strip()

# ---------- setup via API ----------
subprocess.run(["./dev/reset_db.sh"], cwd=ROOT, env={**os.environ, "PGDATABASE": DB}, check=True, capture_output=True)
P = Portal(PORT)
A = P.login("admin", "admin-pass-123")
rev = P.create_user(A, "rita", "reviewer", "Rita Reviewer")
s1 = P.create_user(A, "ava", "student", "Ava Chen", tier_id="constellation")
s2 = P.create_user(A, "ben", "student", "Ben Okafor", tier_id="constellation")
P.rpc(A, "admin_assign_reviewer", {"reviewer_id": rev["id"], "student_id": s1["id"], "assign": True})
T1 = P.login("ava", s1["password"]); T2 = P.login("ben", s2["password"])
C1 = "constellation.C1"

P.rpc(T1, "update_research_profile", {"broad_idea": "Why do some school sports teams improve mid-season?",
      "current_question": "Does practice scheduling predict mid-season improvement in school basketball?",
      "track_primary": "Data analysis", "hours_per_week": "6", "keywords": "sport science, scheduling, performance"})
for k in ["why", "outcomes", "lesson", "example", "activities", "deliverable"]:
    P.rpc(T1, "mark_section_read", {"module_id": C1, "section_key": k})
P.fn(T1, "copilot", {"module_id": C1, "message": "Can you help me narrow my idea about sports teams?"})

def upload(token, sid, name, data):
    path = f"{sid}/{int(time.time()*1000)}-{name}"
    req = urllib.request.Request(f"{B}/storage/v1/object/uploads/{path}", data=data, method="POST",
        headers={"apikey": P.anon, "Authorization": "Bearer " + token, "Content-Type": "text/plain", "x-upsert": "false"})
    urllib.request.urlopen(req).read()
    r = P.rpc(token, "register_upload", {"module_id": C1, "name": name, "size": len(data), "mime": "text/plain", "path": path, "extracted_text": data.decode()})
    return r["id"]

FILE_TXT = b"Inventory row 1: laptop (have)\nInventory row 2: coach interview (can get, ask Mr Diaz by Friday)\n"
fid = upload(T1, s1["id"], "inventory.txt", FILE_TXT)
BODY1 = """Idea Audit

1. Where the idea came from: I play point guard and noticed our team got much better after the winter break. (heard)
2. What irritates me: everyone says "practice more" but our best stretch came when we practised less. (read)
3. What I already know: almost nothing formal yet. (assumed)

Idea Statement v0
I want to understand why some school teams improve in the middle of a season."""
BODY2 = BODY1.replace("3. What I already know: almost nothing formal yet. (assumed)",
    "3. What I already know: two coaching studies suggest rest days matter. (read)\n4. Who could help: our coach and the league statistician. (heard)") \
    + "\nI will compare practice schedules with game results across 12 teams in our league, using public box scores."
DISC = {"honesty": True, "ai_tools": "Compass for brainstorming questions", "human_help": "My mum checked the budget row"}
sub1 = P.rpc(T1, "submit_module", {"module_id": C1, "body": BODY1, "disclosure": DISC, "file_ids": [fid]})
sub_b = P.rpc(T2, "submit_module", {"module_id": C1, "body": "Ben's audit: I want to study river pollution near my town and what changes it over a year.",
                                     "disclosure": {"honesty": True}})
psql(f"update submissions set created_at = now() - interval '7 days' where id = '{sub_b['submission_id']}'")
print("setup ok", sub1, sub_b)

errors = []
def watch(pg, who):
    pg.on("console", lambda m: errors.append(f"[{who}] {m.text}") if m.type == "error" and not any(x in m.text for x in ("fonts.g", "ERR_NAME", "ERR_TUNNEL", "status of 403")) else None)
    pg.on("pageerror", lambda e: errors.append(f"[{who}] pageerror {e}"))

def login(pg, u, pw):
    pg.goto(B + "/#/login"); pg.wait_for_selector("#login")
    pg.fill("#username", u); pg.fill("#password", pw); pg.click("button[type=submit]")
    pg.wait_for_selector(".topbar")

with sync_playwright() as p:
    br = p.chromium.launch()
    ctx = br.new_context(viewport={"width": 1400, "height": 900}, accept_downloads=True)
    pg = ctx.new_page(); watch(pg, "reviewer")
    login(pg, "rita", rev["password"])
    pg.wait_for_selector(".rv-queue")
    rows = pg.locator(".rv-queue tbody tr")
    assert rows.count() == 1, rows.count()
    assert "Ava Chen" in rows.first.inner_text() and "Ben" not in pg.inner_text("main")
    assert pg.inner_text("[data-stat=awaiting]") == "1"
    assert pg.locator("[data-mine]").count() == 0, "reviewer must not see admin toggle"
    shot(pg, "01_queue")

    # filters
    pg.fill(".rv-search input", "zzz"); pg.wait_for_selector("text=No submissions match"); pg.fill(".rv-search input", "")
    pg.select_option("[data-f=kind]", "gate"); pg.wait_for_selector("text=No submissions match"); pg.select_option("[data-f=kind]", "")

    # grading workspace v1
    rows.first.locator("text=Review").click()
    pg.wait_for_selector(".rv-panel [data-crit]")
    assert "Honesty statement confirmed" in pg.inner_text("main")
    assert "Compass for brainstorming" in pg.inner_text("main")
    assert pg.locator(".rv-doc-body .rv-text").inner_text().startswith("Idea Audit")
    with pg.expect_download() as dl:
        pg.click("[data-dl='0']")
    d = dl.value; path = d.path()
    assert d.suggested_filename == "inventory.txt", d.suggested_filename
    assert open(path, "rb").read() == FILE_TXT
    print("download ok")
    shot(pg, "02_grade_v1_empty", full=False)

    # rubric: criterion 1 at Not yet by click, others by keyboard
    pg.locator("[data-crit='0'] [data-level='0']").click()
    pg.locator("[data-crit='1'] .rv-crit-name").click()
    for k in "2323": pg.keyboard.press(k)
    assert pg.locator(".rv-level.on").count() == 5
    assert pg.get_attribute("[data-suggest-val]", "data-suggest-val") == "not_yet"
    assert pg.get_attribute("[data-decision='not_yet']", "aria-pressed") == "true"
    pg.locator("[data-crit='2'] [data-level='3']").hover(); time.sleep(0.25)
    shot(pg, "03_grade_v1_scored", full=False)
    pg.mouse.move(5, 5)
    # template + feedback
    pg.click("[data-tpl='0']"); pg.keyboard.type("Your origin story is vivid and specific.")
    pg.click("[data-tpl='1']"); pg.keyboard.type("Mark every fact as read, heard or assumed, and finish the Irritation List.")
    FB1 = "Your origin story is vivid"
    pg.click("[data-submit]")
    pg.wait_for_selector(".modal .rv-confirm")
    assert "Not yet" in pg.inner_text(".modal")
    shot(pg, "04_confirm_not_yet", full=False)
    pg.click(".modal button:has-text('Return to student')")
    pg.wait_for_function("location.hash === '#/review'")
    pg.wait_for_selector(".rv-empty-good")
    shot(pg, "05_queue_empty")
    st = psql(f"select status from progress where student_id='{s1['id']}' and module_id='{C1}'")
    assert st == "returned", st
    assert "Not yet" in pg.inner_text(".rv-recent")

    # student resubmits v2
    sub2 = P.rpc(T1, "submit_module", {"module_id": C1, "body": BODY2, "disclosure": DISC, "file_ids": [fid]})
    pg.reload(); pg.wait_for_selector(".rv-queue")
    assert "resubmission" in pg.inner_text(".rv-queue")
    pg.click(".rv-queue tbody tr >> text=Review")
    pg.wait_for_selector(".rv-prevfb")
    assert FB1 in pg.inner_text(".rv-prevfb")
    pg.click("[data-mode='diff']")
    pg.wait_for_selector(".rv-diff-add")
    assert pg.locator(".rv-diff-add").count() >= 3 and pg.locator(".rv-diff-del").count() >= 1
    shot(pg, "06_grade_v2_diff", full=False)
    shot(pg, "06b_grade_v2_full")
    # version switcher to v1 shows its review
    pg.click("[data-ver='1']"); pg.wait_for_selector(".rv-vreview")
    assert FB1 in pg.inner_text(".rv-vreview")
    pg.click("[data-ver='2']")
    pg.click("[data-mode='text']")
    # all criteria Strong (level 2) via keyboard
    pg.locator("[data-crit='0'] .rv-crit-name").click()
    for _ in range(5): pg.keyboard.press("3")
    assert pg.get_attribute("[data-suggest-val]", "data-suggest-val") == "pass:2"
    assert pg.get_attribute("[data-stars='2']", "aria-checked") == "true"
    pg.click("[data-tpl='0']"); pg.keyboard.type("The new section on who could help is concrete and well sourced.")
    pg.click(".rv-md summary"); pg.click("[data-held] [data-v='yes']"); pg.click("[data-score] [data-v='2']")
    pg.fill("[data-mdnotes]", "Explained the gap clearly.")
    pg.click("[data-submit]"); pg.wait_for_selector(".modal .rv-confirm")
    assert "2 stars" in pg.inner_text(".modal")
    shot(pg, "07_confirm_pass", full=False)
    pg.click(".modal button:has-text('Submit review')")
    pg.wait_for_function("location.hash === '#/review'")
    row = psql(f"select status||':'||stars from progress where student_id='{s1['id']}' and module_id='{C1}'")
    assert row == "passed:2", row
    md = psql(f"select micro_defense::text from reviews r join submissions s on s.id=r.submission_id where s.id='{sub2['submission_id']}'")
    assert '"held": true' in md and '"score": 2' in md, md

    # read-only view of a reviewed submission
    pg.goto(f"{B}/#/review/submission/{sub2['submission_id']}"); pg.wait_for_selector(".rv-panel >> text=Read only")
    assert "Strong" in pg.inner_text(".rv-right")
    shot(pg, "08_readonly", full=False)

    # student profile + module content modal
    pg.goto(f"{B}/#/review/student/{s1['id']}"); pg.wait_for_selector(".rv-timeline")
    assert "Does practice scheduling" in pg.inner_text("main")
    shot(pg, "09_student")
    pg.click("[data-view='constellation.C1']"); pg.wait_for_selector(".modal .rv-sec")
    assert pg.locator(".modal .rv-sec.is-staff").count() >= 1
    shot(pg, "10_module_modal", full=False)
    pg.click(".modal [data-close]")

    pg.goto(f"{B}/#/review/students"); pg.wait_for_selector(".rv-student-card")
    assert pg.locator(".rv-student-card").count() == 1
    shot(pg, "11_students")

    # not-assigned student: graceful error (the browser logs the expected 403 responses; they are filtered above)
    pg.goto(f"{B}/#/review/student/{s2['id']}"); pg.wait_for_selector(".rv-error")
    assert "not assigned" in pg.inner_text(".rv-error")
    shot(pg, "12_denied", full=False)
    pg.goto(f"{B}/#/review/submission/{sub_b['submission_id']}"); pg.wait_for_selector(".rv-error")
    assert "not assigned" in pg.inner_text(".rv-error")

    # mobile
    m = br.new_context(viewport={"width": 375, "height": 812}, device_scale_factor=2)
    mp = m.new_page(); watch(mp, "mobile")
    login(mp, "rita", rev["password"])
    P.rpc(T1, "mark_section_read", {"module_id": "constellation.C2", "section_key": "why"})
    mp.goto(f"{B}/#/review/submission/{sub2['submission_id']}"); mp.wait_for_selector(".rv-panel")
    shot(mp, "13_mobile_readonly")
    mp.goto(f"{B}/#/review/student/{s1['id']}"); mp.wait_for_selector(".rv-timeline"); shot(mp, "14_mobile_student")
    sw = mp.evaluate("document.documentElement.scrollWidth"); assert sw <= 376, f"horizontal overflow {sw}"
    m.close()

    # admin: sees both students, toggle maps to mine:true
    a = br.new_context(viewport={"width": 1400, "height": 900}, accept_downloads=True); ap = a.new_page(); watch(ap, "admin")
    login(ap, "admin", "admin-pass-123")
    ap.goto(f"{B}/#/review"); ap.wait_for_selector(".rv-queue")
    assert "Ben Okafor" in ap.inner_text(".rv-queue") and ap.locator(".rv-queue tr.is-overdue").count() == 1
    shot(ap, "15_admin_queue")
    ap.goto(f"{B}/#/review/students"); ap.wait_for_selector(".rv-student-card")
    assert ap.locator(".rv-student-card").count() == 2
    ap.check("[data-mine]", force=True); ap.wait_for_selector("text=No students assigned yet")
    ap.uncheck("[data-mine]", force=True); ap.wait_for_selector(".rv-student-card")
    # admin grades Ben's gate-free module on mobile-ish width to cover the open workspace layout
    ap.set_viewport_size({"width": 375, "height": 812})
    ap.goto(f"{B}/#/review"); ap.wait_for_selector(".rv-queue"); shot(ap, "16_mobile_queue")
    sw = ap.evaluate("document.documentElement.scrollWidth"); assert sw <= 376, f"horizontal overflow {sw}"
    ap.goto(f"{B}/#/review/submission/{sub_b['submission_id']}"); ap.wait_for_selector(".rv-panel [data-crit]")
    shot(ap, "17_mobile_grade")
    sw = ap.evaluate("document.documentElement.scrollWidth"); assert sw <= 376, f"horizontal overflow {sw}"
    # sticky mobile submit bar: visible, and tapping it with nothing scored shows the rubric problems
    expect(ap.locator(".rv-mbar [data-mbar-submit]")).to_be_visible()
    ap.click("[data-mbar-submit]"); expect(ap.locator(".rv-problems")).to_be_visible()
    shot(ap, "17b_mobile_bar", full=False)
    # submit-and-continue: Ben sends C2 while C1 is still waiting; the queue groups both under Ben, oldest first
    sub_b2 = P.rpc(T2, "submit_module", {"module_id": "constellation.C2", "body": "Ben's C2 draft about river sampling plans. " * 12, "disclosure": {"honesty": True}})
    ap.goto(f"{B}/#/review"); ap.wait_for_selector(".rv-queue")
    ben_rows = ap.locator(".rv-queue tbody tr[data-student='%s']" % s2["id"])
    expect(ben_rows).to_have_count(2)
    expect(ben_rows.first).to_contain_text("2 waiting"); expect(ben_rows.first).to_contain_text("C1")
    expect(ben_rows.nth(1)).to_have_class(re.compile("rv-grp-more")); expect(ben_rows.nth(1)).to_contain_text("C2")
    assert ap.locator(".rv-queue tbody tr").first.get_attribute("data-student") == s2["id"], "oldest student first"
    shot(ap, "18_mobile_grouped")
    sw = ap.evaluate("document.documentElement.scrollWidth"); assert sw <= 376, f"horizontal overflow {sw}"
    ap.set_viewport_size({"width": 1400, "height": 900}); ap.reload(); ap.wait_for_selector(".rv-queue"); shot(ap, "19_grouped_desktop")
    # gzip-stored upload opens as the original
    import gzip as _gz
    gz_raw = b"Compressed field notes line\n" * 2000
    gpath = f"{s1['id']}/{int(time.time()*1000)}-notes.txt.gz"
    req = urllib.request.Request(f"{B}/storage/v1/object/uploads/{gpath}", data=_gz.compress(gz_raw), method="POST",
        headers={"apikey": P.anon, "Authorization": "Bearer " + T1, "Content-Type": "application/gzip", "x-upsert": "false"})
    urllib.request.urlopen(req).read()
    gid = P.rpc(T1, "register_upload", {"module_id": "constellation.C2", "name": "notes.txt.gz", "size": 100, "mime": "text/plain", "path": gpath, "extracted_text": "notes"})["id"]
    gsub = P.rpc(T1, "submit_module", {"module_id": "constellation.C2", "body": "Ava C2 with compressed notes attached for the reviewer. " * 12, "disclosure": {"honesty": True}, "file_ids": [gid]})
    ap.goto(f"{B}/#/review/submission/{gsub['submission_id']}"); ap.wait_for_selector(".rv-file")
    expect(ap.locator(".rv-file-name")).to_have_text("notes.txt")
    with ap.expect_download() as dl: ap.click(".rv-file [data-dl]")
    d = dl.value; assert d.suggested_filename == "notes.txt", d.suggested_filename
    assert open(d.path(), "rb").read() == gz_raw, "download was not decompressed"
    print("grouping, mobile bar and gz download ok")
    a.close()
    br.close()

print("console errors:", errors)
assert not errors, errors
print("ALL REVIEWER TESTS PASSED")
