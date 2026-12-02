"""End-to-end test of the student area.
Run:  PGDATABASE=portal_student ./dev/reset_db.sh
      PGDATABASE=portal_student PORT=8791 node dev/server.mjs &
      python3 tests/student_test.py"""
import base64, io, os, sys, time, zipfile
sys.path.insert(0, os.path.dirname(__file__))
from helpers import Portal, ApiErr
from playwright.sync_api import sync_playwright

PORT = int(os.environ.get("PORT", 8791))
B = f"http://localhost:{PORT}"
SHOTS = os.path.join(os.path.dirname(__file__), "shots")
os.makedirs(SHOTS, exist_ok=True)
P = Portal(PORT)
A = P.login("admin", "admin-pass-123")
P.rpc(A, "admin_settings", {"set": {"copilot_daily_limit": 30}})
uname = f"stu{int(time.time()) % 100000}"
U = P.create_user(A, uname, "student", "Asha Raman", "constellation")
S = P.login(U["username"], U["password"])

errors, fails = [], []
def check(cond, msg):
    print(("  ok   " if cond else "  FAIL ") + msg)
    if not cond: fails.append(msg)

def shot(pg, name, full=False):
    pg.screenshot(path=os.path.join(SHOTS, f"student_{name}.png"), full_page=full)

def make_docx(paras):
    body = "".join(f"<w:p><w:r><w:t>{t}</w:t></w:r></w:p>" for t in paras)
    xml = ('<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">'
           f'<w:body>{body}<w:p><w:r><w:t>Tab</w:t><w:tab/><w:t>and &amp; entity</w:t></w:r></w:p></w:body></w:document>')
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w", zipfile.ZIP_DEFLATED) as z:
        z.writestr("[Content_Types].xml", '<?xml version="1.0"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"/>')
        z.writestr("_rels/.rels", '<?xml version="1.0"?><Relationships/>')
        z.writestr("word/document.xml", xml)
    return buf.getvalue()

def module(mid): return P.rpc(S, "get_module", {"module_id": mid})

DRAFT = ("My Idea Statement v0. I want to study how canteen noise affects how much food students leave uneaten. "
         "I will measure noise with a phone app and weigh leftover food on three days.")

with sync_playwright() as p:
    br = p.chromium.launch()
    ctx = br.new_context(viewport={"width": 1360, "height": 900})
    pg = ctx.new_page()
    pg.on("console", lambda m: errors.append(m.text) if m.type == "error" else None)
    pg.on("pageerror", lambda e: errors.append(str(e)))

    print("1. login and dashboard")
    pg.goto(B); pg.fill("#username", U["username"]); pg.fill("#password", U["password"]); pg.click("button[type=submit]")
    pg.wait_for_selector(".s-hero"); pg.wait_for_timeout(400)
    hero = pg.inner_text(".s-hero")
    check("Constellation" in hero and "20 more stars to complete Constellation" in hero, "hero shows tier and stars to go")
    check("start here" in pg.inner_text(".s-cta").lower(), "first CTA points to WELCOME")
    check(pg.locator(".s-mod.is-locked").count() >= 8, "later modules are locked")
    check(pg.locator('a.s-mod[href*="constellation.C2"]').count() == 0, "C2 not clickable before C1 submitted")
    shot(pg, "dashboard", True)

    print("2. WELCOME reading")
    pg.click(".s-cta"); pg.wait_for_selector(".s-sec")
    check(pg.locator('[data-view="submit"]').count() == 0, "info module has no Submit entry")
    n = pg.locator(".s-toc-item").count()
    for i in range(n):
        pg.click("[data-next]"); pg.wait_for_timeout(250)
    pg.wait_for_selector(".s-hero")
    w = module("constellation.WELCOME")
    check(len(w["progress"]["sections_read"]) == n, f"all {n} WELCOME sections marked read")
    check("C1" in pg.inner_text(".s-cta") and "start here" not in pg.inner_text(".s-cta").lower(), "CTA now points to C1")

    print("3. C1 module player")
    pg.click('a.s-mod[href*="constellation.C1"]'); pg.wait_for_selector(".s-sec")
    secs = pg.locator(".s-toc-item:not(.s-toc-act)").count()
    check(secs == 10, f"C1 shows 10 student sections (staff hidden), got {secs}")
    check("deliverable" in pg.inner_text(".s-mhead").lower() and "prerequisites" in pg.inner_text(".s-mhead").lower(), "header shows deliverable and prerequisites")
    shot(pg, "module")
    pg.click("[data-next]"); pg.wait_for_timeout(300)
    pg.click("[data-next]"); pg.wait_for_timeout(300)
    check(pg.locator(".s-toc-item.is-read").count() == 2, "two sections checked in sidebar")
    pg.locator(".s-toc-item", has_text="Worked example").click(); pg.wait_for_timeout(200)
    check("Worked example" in pg.inner_text(".s-sec h2"), "sidebar selects a section")
    pg.reload(); pg.wait_for_selector(".s-sec")
    check("Worked example" in pg.inner_text(".s-sec h2"), "last open section remembered after reload")
    shot(pg, "module_section", False)

    print("4. Submit panel: autosave, uploads, disclosure")
    pg.click('[data-view="submit"]'); pg.wait_for_selector(".s-editor")
    check("What to submit" in pg.inner_text(".s-wts") and pg.locator(".s-wts-list li").count() >= 3, "What to submit summary built from deliverable")
    pg.fill(".s-editor", DRAFT[:60])
    pg.wait_for_function("document.querySelector('[data-save]').textContent.includes('Saved')", timeout=6000)
    check(module("constellation.C1")["progress"]["draft_body"] == DRAFT[:60], "debounced autosave stored draft")
    pg.fill(".s-editor", DRAFT); pg.click(".s-wts h3")  # blur
    pg.wait_for_function("document.querySelector('[data-save]').textContent.includes('Saved')", timeout=6000)
    pg.wait_for_timeout(300)
    check(module("constellation.C1")["progress"]["draft_body"] == DRAFT, "blur save stored full draft")
    check("words" in pg.inner_text("[data-wc]"), "word count shown")

    tmp = "/tmp/student_test_files"; os.makedirs(tmp, exist_ok=True)
    open(f"{tmp}/notes.txt", "w").write("Search log: canteen noise decibels school lunch waste")
    open(f"{tmp}/idea.docx", "wb").write(make_docx(["Idea Audit answers", "Noise makes students leave"]))
    pg.set_input_files("[data-file]", f"{tmp}/notes.txt")
    pg.wait_for_selector(".s-upl:not(.is-uploading) >> text=notes.txt", timeout=8000)
    pg.set_input_files("[data-file]", f"{tmp}/idea.docx")
    pg.wait_for_selector(".s-upl:not(.is-uploading) >> text=idea.docx", timeout=8000)
    ups = module("constellation.C1")["uploads"]
    check(len(ups) == 2 and all(u["has_text"] for u in ups), "two uploads registered with extracted text")
    check(all(u["path"].startswith(f"{U['id']}/constellation.C1/") for u in ups), "upload path uses student/module prefix")
    check(pg.locator(".s-upl >> text=Text readable").count() == 2, "uploads show text readable")

    # docx unit test via the module
    b64 = base64.b64encode(make_docx(["Hello docx", "Second para"])).decode()
    txt = pg.evaluate("""async (b64) => {
        const { extractText } = await import('./js/extract.js');
        const bytes = Uint8Array.from(atob(b64), c => c.charCodeAt(0));
        const f = new File([bytes], 'x.docx', { type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' });
        const big = new File(['a'.repeat(70000)], 'big.txt', { type: 'text/plain' });
        const other = new File([new Uint8Array([1,2,3])], 'pic.png', { type: 'image/png' });
        return [await extractText(f), (await extractText(big)).length, await extractText(other)];
    }""", b64)
    check(txt[0] == "Hello docx\nSecond para\nTab\tand & entity", f"docx extraction: {txt[0]!r}")
    check(txt[1] == 60000 and txt[2] == "", "txt capped at 60000, png returns ''")

    # extra upload then delete
    open(f"{tmp}/junk.md", "w").write("# junk")
    pg.set_input_files("[data-file]", f"{tmp}/junk.md")
    pg.wait_for_selector(".s-upl:not(.is-uploading) >> text=junk.md", timeout=8000)
    pg.locator(".s-upl", has_text="junk.md").locator("[data-del]").click()
    pg.click(".modal .btn-danger"); pg.wait_for_timeout(600)
    check(pg.locator(".s-upl", has_text="junk.md").count() == 0 and len(module("constellation.C1")["uploads"]) == 2, "delete upload works")

    # disclosure: try submit without honesty
    pg.locator(".s-pill", has_text="Compass").click()
    pg.locator(".s-pill", has_text="Grammarly").click()
    pg.fill('[name="used_for"]', "Compass suggested search terms; Grammarly fixed spelling.")
    pg.check('[name="output_use"][value="changed"]')
    pg.fill('[name="people"]', "My teacher suggested one source.")
    pg.fill('[name="own_work"]', "The idea and every sentence of the statement.")
    pg.click("[data-submit]"); pg.wait_for_timeout(200)
    check("honesty" in pg.inner_text("[data-errs]"), "missing honesty blocks submit with message")
    pg.check('[name="honesty"]'); pg.wait_for_timeout(1800)
    d = module("constellation.C1")["progress"]["draft_disclosure"]
    check(d.get("tools") == ["Compass", "Grammarly"] and d.get("honesty") is True, "disclosure autosaved")
    shot(pg, "submit", True)
    pg.click("[data-submit]"); pg.wait_for_selector(".modal")
    check("attempt 1 of 3" in pg.inner_text(".modal"), "confirm dialog mentions attempt")
    pg.click(".modal .btn-primary")
    pg.wait_for_selector(".s-elig >> text=Under review", timeout=8000)
    check(pg.locator("[data-submit]").is_disabled(), "submit disabled while under review")
    check(pg.locator(".s-editor").get_attribute("readonly") is not None, "editor read only while under review")
    m1 = module("constellation.C1")
    check(m1["state"]["status"] == "submitted" and len(m1["submissions"][0]["file_ids"]) == 2, "submission stored with 2 files")
    shot(pg, "submitted")

    print("5. C2 unlocked for reading, submit restricted")
    pg.goto(B + "/#/student"); pg.wait_for_selector(".s-hero")
    check(pg.locator('a.s-mod[href*="constellation.C2"]').count() == 1, "C2 now clickable")
    check(pg.locator('a.s-mod[href*="constellation.C3"]').count() == 0, "C3 still locked")
    pg.click('a.s-mod[href*="constellation.C2"]'); pg.wait_for_selector(".s-sec")
    pg.click('[data-view="submit"]'); pg.wait_for_selector(".s-editor")
    check(pg.locator("[data-submit]").is_disabled(), "C2 submit disabled")
    el = pg.inner_text(".s-elig")
    check("earlier modules pass" in el and "C1 (under review)" in el, "C2 explains why (waiting on C1)")
    check(pg.locator(".s-editor").get_attribute("readonly") is None, "C2 drafting still allowed")
    shot(pg, "c2_restricted")
    pg.goto(B + "/#/student/module/constellation.C3"); pg.wait_for_selector(".s-locked")
    check("unlocks" in pg.inner_text(".s-locked"), "C3 direct link shows locked error")

    print("6. Review not_yet, resubmit, pass with 2 stars")
    sid = m1["submissions"][0]["id"]
    P.rpc(A, "review_submission", {"submission_id": sid, "decision": "not_yet", "stars": 0,
        "feedback": "Good start. **Narrow the population**: which school, which year group?\n- Add the 14-row inventory\n- Say how you will weigh food"})
    pg.goto(B + "/#/student"); pg.wait_for_selector(".s-alert")
    check("revise" in pg.inner_text(".s-alerts").lower(), "dashboard alert for returned module")
    shot(pg, "dashboard_returned")
    pg.click(".s-alert a"); pg.wait_for_selector(".s-review")
    fb = pg.inner_text(".s-fb")
    check("Not yet" in fb and "Narrow the population" in fb and "Portal Admin" in fb, "feedback panel shows decision, md feedback, reviewer")
    check(pg.locator(".s-review-body strong").count() >= 1 and pg.locator(".s-review-body li").count() == 2, "feedback rendered with md()")
    shot(pg, "feedback_returned")
    pg.click(".s-fb-text summary"); pg.click("[data-load]"); pg.wait_for_selector(".s-editor")
    check(pg.input_value(".s-editor") == DRAFT, "old version loaded into editor")
    pg.fill(".s-editor", DRAFT + " Population: Year 10 students at Riverside School, autumn term 2026.")
    pg.click("[data-submit]"); pg.wait_for_selector(".modal")
    check("attempt 2 of 3" in pg.inner_text(".modal"), "resubmission is attempt 2")
    pg.click(".modal .btn-primary"); pg.wait_for_selector(".s-elig >> text=Under review", timeout=8000)
    sid2 = module("constellation.C1")["submissions"][0]["id"]
    P.rpc(A, "review_submission", {"submission_id": sid2, "decision": "pass", "stars": 2,
        "scores": [{"criterion": "Idea clarity", "level": 2}, {"criterion": "Constraint honesty", "level": 3}],
        "feedback": "Much sharper. The population is clear and the plan is realistic."})
    pg.reload(); pg.wait_for_selector(".s-mhead")
    pg.click('[data-view="feedback"]'); pg.wait_for_selector(".s-review")
    fb = pg.inner_text(".s-fb")
    check("2 of 3 stars" in fb and "Passed" in fb and fb.count("Version") >= 2, "feedback shows pass with 2 stars and both versions")
    check(pg.locator(".s-fb-item").first.locator(".stars .on").count() == 2, "two filled stars on latest review")
    shot(pg, "feedback_passed", True)
    pg.goto(B + "/#/student"); pg.wait_for_selector(".s-hero")
    hero = pg.inner_text(".s-hero")
    check("18 more stars" in hero, "dashboard shows 18 more stars")
    check(pg.locator('a.s-mod[href*="constellation.C1"] .stars .on').count() == 2, "journey shows 2 stars on C1")

    print("7. Compass")
    pg.goto(B + "/#/student/module/constellation.C2"); pg.wait_for_selector(".s-mhead")
    pg.click('[data-view="submit"]'); pg.wait_for_selector(".s-editor")
    pg.set_input_files("[data-file]", f"{tmp}/notes.txt")
    pg.wait_for_selector(".s-upl:not(.is-uploading) >> text=notes.txt", timeout=8000)
    pg.click(".s-fab"); pg.wait_for_selector(".s-starter")
    check("won't write your submission" in pg.inner_text(".s-drawer"), "Compass note shown")
    check("0 / 30 questions today" in pg.inner_text("[data-usage]"), "usage shown")
    shot(pg, "compass_empty")
    pg.locator(".s-file-chip", has_text="notes.txt").click()
    pg.locator(".s-starter", has_text="deliverable").click()
    pg.wait_for_selector(".s-msg-assistant:not(.s-typing)", timeout=8000)
    reply = pg.inner_text(".s-msg-assistant:not(.s-typing)")
    check("C2" in reply and "notes.txt" in reply, "Compass reply uses module and attached file")
    pg.fill("#compass-input", "What should I search for?\nKeep it short")
    check(pg.input_value("#compass-input").count("\n") == 1, "Shift+Enter style newline kept")
    pg.press("#compass-input", "Enter")
    pg.wait_for_function("document.querySelectorAll('.s-msg-assistant:not(.s-typing)').length >= 2", timeout=8000)
    check("2 / 30" in pg.inner_text("[data-usage]"), "usage updates")
    shot(pg, "compass_chat")
    pg.keyboard.press("Escape"); pg.wait_for_timeout(300)
    pg.reload(); pg.wait_for_selector(".s-fab"); pg.click(".s-fab")
    pg.wait_for_function("document.querySelectorAll('.s-msg').length >= 4", timeout=6000)
    check(pg.locator(".s-msg-user").count() == 2, "history reloaded")
    P.rpc(A, "admin_settings", {"set": {"copilot_daily_limit": 2}})
    pg.reload(); pg.wait_for_selector(".s-fab"); pg.click(".s-fab"); pg.wait_for_selector(".s-msg")
    usage = pg.inner_text("[data-usage]")
    check("2 / 2" in usage, f"limit reflected: {usage}")
    P.rpc(A, "admin_settings", {"set": {"copilot_daily_limit": 30}})
    pg.reload(); pg.wait_for_selector(".s-fab"); pg.click(".s-fab"); pg.wait_for_selector(".s-msg")
    P.rpc(A, "admin_settings", {"set": {"copilot_daily_limit": 2}})
    pg.fill("#compass-input", "One more question"); pg.press("#compass-input", "Enter")
    pg.wait_for_selector(".s-chat-error", timeout=6000)
    check("Daily limit" in pg.inner_text(".s-chat-error") and pg.input_value("#compass-input") == "One more question", "429 shown and text kept")
    shot(pg, "compass_429")
    P.rpc(A, "admin_settings", {"set": {"copilot_daily_limit": 30}})
    pg.goto(B + "/#/student"); pg.wait_for_selector(".s-fab"); pg.click(".s-fab"); pg.wait_for_selector(".s-starter")
    check("How do I turn" in pg.inner_text(".s-drawer"), "dashboard Compass uses general history and starters")

    print("8. Research profile")
    pg.goto(B + "/#/student/research"); pg.wait_for_selector(".s-research-form")
    pg.fill('[name="broad_idea"]', "Noise in school canteens and food waste")
    pg.fill('[name="current_question"]', "Do louder canteens lead to more uneaten food among Year 10 students?")
    pg.select_option('[name="track_primary"]', label="T3 Social and Behavioural")
    pg.select_option('[name="track_secondary"]', label="T2 Computational and Data")
    pg.fill('[name="hours_per_week"]', "6"); pg.fill('[name="keywords"]', "noise, food waste")
    pg.fill('[name="constraints"]', "No lab; school permission needed"); pg.fill('[name="method"]', "Observation")
    pg.click(".s-research-form button[type=submit]"); pg.wait_for_selector("text=Saved just now")
    r = P.rpc(S, "get_session")["profile"]["research"]
    check(r.get("track_primary") == "T3 Social and Behavioural" and r.get("hours_per_week") == "6", "research profile saved")
    shot(pg, "research", True)
    pg.goto(B + "/#/student"); pg.wait_for_selector(".s-snap")
    check("Do louder canteens" in pg.inner_text(".s-snap"), "dashboard snapshot shows question")
    shot(pg, "dashboard_after", True)

    print("9. Mobile 375px")
    m = br.new_context(viewport={"width": 375, "height": 812}, device_scale_factor=2)
    mp = m.new_page()
    mp.on("console", lambda x: errors.append(x.text) if x.type == "error" else None)
    mp.on("pageerror", lambda e: errors.append(str(e)))
    mp.goto(B); mp.fill("#username", U["username"]); mp.fill("#password", U["password"]); mp.click("button[type=submit]")
    mp.wait_for_selector(".s-hero"); mp.wait_for_timeout(300)
    ow = mp.evaluate("document.documentElement.scrollWidth")
    check(ow <= 375, f"no horizontal overflow on dashboard ({ow})")
    mp.screenshot(path=f"{SHOTS}/student_m_dashboard.png", full_page=True)
    mp.evaluate("localStorage.removeItem('primora.student.view.constellation.C2')")
    mp.goto(B + "/#/student/module/constellation.C2"); mp.wait_for_selector(".s-sec"); mp.wait_for_timeout(300)
    ow = mp.evaluate("document.documentElement.scrollWidth")
    check(ow <= 375, f"no horizontal overflow on module ({ow})")
    mp.screenshot(path=f"{SHOTS}/student_m_module.png")
    mp.click(".s-side-toggle"); mp.wait_for_timeout(200)
    mp.screenshot(path=f"{SHOTS}/student_m_toc.png")
    mp.click('[data-view="submit"]'); mp.wait_for_selector(".s-editor"); mp.wait_for_timeout(300)
    ow = mp.evaluate("document.documentElement.scrollWidth")
    check(ow <= 375, f"no horizontal overflow on submit ({ow})")
    mp.screenshot(path=f"{SHOTS}/student_m_submit.png", full_page=True)
    mp.click(".s-fab"); mp.wait_for_selector(".s-msg"); mp.wait_for_timeout(300)
    mp.screenshot(path=f"{SHOTS}/student_m_compass.png")
    mp.goto(B + "/#/student/research"); mp.wait_for_selector(".s-research-form"); mp.wait_for_timeout(200)
    ow = mp.evaluate("document.documentElement.scrollWidth")
    check(ow <= 375, f"no horizontal overflow on research ({ow})")
    mp.screenshot(path=f"{SHOTS}/student_m_research.png", full_page=True)
    br.close()

real = [e for e in errors if "fonts.g" not in e and "ERR_TUNNEL" not in e and "ERR_NAME" not in e
        and "status of 429" not in e and "status of 400" not in e]
check(not real, f"no console errors {real[:5]}")
print("\nFAILED:" if fails else "\nALL PASSED", fails)
