"""End-to-end test of the admin console.
Run:  PGDATABASE=portal_admin ./dev/reset_db.sh && PGDATABASE=portal_admin PORT=8793 node dev/server.mjs &
      python3 tests/admin_test.py
"""
import os, re, subprocess, sys, time
from playwright.sync_api import sync_playwright, expect
sys.path.insert(0, os.path.dirname(__file__))
from helpers import Portal

PORT = int(os.environ.get("PORT", 8793))
B = f"http://localhost:{PORT}"
SHOTS = os.path.join(os.path.dirname(__file__), "shots")
os.makedirs(SHOTS, exist_ok=True)
P = Portal(PORT)
errors = []
ok_count = 0

def ok(msg):
    global ok_count; ok_count += 1; print("  ok -", msg)

def shot(pg, name, full=True):
    pg.wait_for_timeout(250)
    pg.screenshot(path=os.path.join(SHOTS, f"admin_{name}.png"), full_page=full)

def track(pg):
    pg.on("console", lambda m: errors.append(f"{pg.url} :: {m.text}") if m.type == "error" else None)
    pg.on("pageerror", lambda e: errors.append(f"{pg.url} :: {e}"))

def psql(sql):
    return subprocess.run(["psql", "-U", "postgres", "-d", os.environ.get("PGDATABASE", "portal_admin"), "-tAc", sql], capture_output=True, text=True, check=True).stdout.strip()

def new_page(browser, w=1360, h=900):
    ctx = browser.new_context(viewport={"width": w, "height": h}, accept_downloads=True)
    ctx.grant_permissions(["clipboard-read", "clipboard-write"], origin=B)
    pg = ctx.new_page(); track(pg)
    return ctx, pg

def nav(pg, route):
    url = B + "/#/" + route
    if pg.url == url: pg.reload()
    else: pg.goto(url)

def login(pg, user, pw):
    pg.goto(B + "/#/login"); pg.wait_for_selector("#login")
    pg.fill("#username", user); pg.fill("#password", pw); pg.click("#login button[type=submit]")

def skip_phrase(pg):
    """The forced password change is followed by the one-time recovery code step."""
    try: pg.wait_for_selector("[data-rc-done], .topbar .mainnav", timeout=8000)
    except Exception: return
    if pg.locator("[data-rc-done]").count():
        if pg.locator("[data-rc-saved]").count(): pg.check("[data-rc-saved]")
        pg.click("[data-rc-done]")

def cred_password(pg):
    m = pg.locator(".adm-cred-modal")
    expect(m).to_be_visible()
    pw = m.locator("[data-cred-pw]").inner_text().strip()
    assert re.match(r"^[a-z]+-[a-z]+-[a-z]+-\d{4}$", pw), pw
    return pw

def close_modal(pg):
    pg.locator(".modal-backdrop .modal-foot button", has_text="Done").last.click()
    expect(pg.locator(".modal-backdrop")).to_have_count(0)

def add_person(pg, role, name, tier=None, reviewer=None):
    pg.click("[data-add]")
    dlg = pg.locator(".modal-backdrop").last
    dlg.locator(".adm-seg label", has_text=role.title()).click()
    dlg.locator("[name=full_name]").fill(name)
    if tier: dlg.locator("[name=tier_id]").select_option(tier)
    if reviewer:
        val = dlg.locator("[name=reviewer_id] option", has_text=reviewer).first.get_attribute("value")
        dlg.locator("[name=reviewer_id]").select_option(val)
    username = dlg.locator("[name=username]").input_value()
    dlg.locator(".modal-foot .btn-primary").click()
    pw = cred_password(pg)
    return username, pw

def user_row(pg, username):
    return pg.locator(".adm-people-table tbody tr").filter(has=pg.locator("td[data-label=Username]", has_text=re.compile(f"^{re.escape(username)}$")))

def row_menu(pg, username, item):
    user_row(pg, username).locator("[data-menu-open]").click()
    pg.locator(".adm-pop").get_by_text(item, exact=True).click()

def confirm(pg, label):
    pg.locator(".modal-backdrop").last.locator(".modal-foot button", has_text=label).click()

def wait_table(pg):
    pg.wait_for_selector(".adm-people-table")

with sync_playwright() as p:
    browser = p.chromium.launch()
    actx, A = new_page(browser)

    print("1. admin login and overview")
    login(A, "admin", "admin-pass-123")
    A.wait_for_selector(".adm-stats")
    expect(A.locator(".adm-stat")).to_have_count(8)
    ok("overview with 8 stat cards")

    print("2. create student, reviewer and admin through the UI")
    nav(A, "admin/users"); wait_table(A)
    rev_user, rev_pw = add_person(A, "reviewer", "Priya Nair")
    assert rev_user == "priya.nair", rev_user
    shot(A, "credentials_modal", full=False)
    # copy message lands on the clipboard
    A.locator(".adm-cred-modal .modal-foot button", has_text="Copy message").click()
    clip = A.evaluate("navigator.clipboard.readText()")
    assert "priya.nair" in clip and rev_pw in clip and "Hi Priya" in clip, clip
    ok("credentials modal shows temp password; copy message works")
    close_modal(A)
    stu_user, stu_pw = add_person(A, "student", "Aanya Sharma", tier="constellation", reviewer="Priya Nair")
    close_modal(A)
    adm_user, adm_pw = add_person(A, "admin", "Rahul Verma")
    close_modal(A)
    A.wait_for_timeout(400)
    expect(A.locator("tr", has_text="aanya.sharma").locator(".adm-person")).to_have_text("Priya Nair")
    ok(f"created {stu_user}, {rev_user}, {adm_user}; student assigned to reviewer at creation")
    # add person validation: duplicate username
    A.click("[data-add]")
    dlg = A.locator(".modal-backdrop").last
    dlg.locator("[name=full_name]").fill("Aanya Sharma")
    assert dlg.locator("[name=username]").input_value() == "aanya.sharma2"
    dlg.locator("[name=username]").fill("aanya.sharma")
    dlg.locator("[name=tier_id]").select_option("constellation")
    dlg.locator(".modal-foot .btn-primary").click()
    expect(dlg.locator(".form-error")).to_contain_text("already taken")
    shot(A, "add_person_error", full=False)
    dlg.locator("[data-close]").click()
    ok("username suggestion avoids duplicates; duplicate rejected")

    print("3. new student: forced password change")
    sctx, S = new_page(browser)
    login(S, stu_user, stu_pw)
    S.wait_for_selector("#pw1")
    assert "#/account/password" in S.url
    S.fill("#pw1", "aanya-new-pass-1"); S.fill("#pw2", "aanya-new-pass-1"); S.click("#pw button[type=submit]")
    skip_phrase(S)
    S.wait_for_function("location.hash.startsWith('#/student')")
    ok("forced change-password screen, then #/student")
    sctx.close()

    print("4. forgot password -> admin overview -> reset -> login")
    fctx, F = new_page(browser)
    F.goto(B + "/#/forgot"); F.click("[data-opt=admin]"); F.fill("#username", stu_user); F.click("#forgot button")
    F.wait_for_selector(".notice:not([hidden])")
    fctx.close()
    nav(A, "admin"); A.wait_for_selector("[data-resets]")
    row = A.locator("[data-resets] li", has_text=stu_user)
    expect(row).to_have_count(1)
    expect(A.locator(".adm-stat.alert", has_text="Password resets")).to_have_count(1)
    shot(A, "overview_reset_request")
    ok("reset request shows on overview with a red stat")
    row.locator("[data-reset]").click()
    new_pw = cred_password(A)
    close_modal(A)
    expect(A.locator("[data-resets]")).to_contain_text("No open requests")
    sctx, S = new_page(browser)
    login(S, stu_user, new_pw); S.wait_for_selector("#pw1")
    S.fill("#pw1", "aanya-pass-123"); S.fill("#pw2", "aanya-pass-123"); S.click("#pw button[type=submit]")
    skip_phrase(S)
    S.wait_for_function("location.hash.startsWith('#/student')")
    sctx.close()
    ok("signed in with the new temp password")
    # dismiss flow
    P._req("/rest/v1/rpc/request_password_reset", {"p": {"username": rev_user}})
    nav(A, "admin"); A.wait_for_selector("[data-resets] [data-dismiss]")
    A.locator("[data-resets] [data-dismiss]").first.click(); confirm(A, "Dismiss")
    expect(A.locator("[data-resets]")).to_contain_text("No open requests")
    ok("dismiss request")

    print("5. bulk add 3 users")
    nav(A, "admin/users"); wait_table(A)
    A.click("[data-bulk]")
    A.fill(".adm-bulk-input", "full_name,username,role,tier\nKabir Rao,,student,constellation\nMeera Iyer,meera.i,student,North Star\nDr Sunil Das,sunil.das,reviewer,\nBad Row,priya.nair,student,\nNo Tier,,student,")
    A.click("[data-check]")
    expect(A.locator(".adm-row-bad")).to_have_count(2)
    shot(A, "bulk_preview", full=False)
    A.click("[data-go]")
    A.wait_for_selector(".adm-progress-head:has-text('Finished')")
    expect(A.locator(".adm-bulk .adm-pw")).to_have_count(3)
    shot(A, "bulk_results", full=False)
    with A.expect_download() as dl:
        A.click("[data-csv]")
    csv = open(dl.value.path()).read()
    assert csv.count("created") == 3 and "kabir.rao" in csv and "meera.i" in csv, csv
    A.locator(".adm-bulk [data-close]").last.click()
    ok("bulk created 3, skipped 2 bad lines, CSV downloaded")

    print("6. assign a reviewer through the menu")
    nav(A, "admin/users"); wait_table(A)
    row_menu(A, "kabir.rao", "Manage reviewers")
    dlg = A.locator(".modal-backdrop").last
    dlg.locator(".adm-check-row", has_text="Dr Sunil Das").locator("input").check()
    dlg.locator(".adm-check-row", has_text="Priya Nair").locator("input").check()
    shot(A, "assign_reviewers", full=False)
    dlg.locator(".modal-foot .btn-primary").click()
    A.wait_for_timeout(600)
    expect(A.locator("tr", has_text="kabir.rao").locator(".adm-person")).to_have_count(2)
    ok("two reviewers assigned")

    print("7. deactivate, cannot sign in, reactivate")
    row_menu(A, "meera.i", "Deactivate"); confirm(A, "Deactivate")
    expect(A.locator("tr", has_text="meera.i")).to_contain_text("Disabled")
    bulk_pw = re.search(r"meera\.i,student,northstar,([^,]+),", csv).group(1)
    dctx, D = new_page(browser)
    login(D, "meera.i", bulk_pw)
    expect(D.locator(".form-error")).to_contain_text("disabled")
    ok("disabled user blocked at sign in")
    row_menu(A, "meera.i", "Reactivate"); confirm(A, "Reactivate")
    expect(A.locator("tr", has_text="meera.i")).to_contain_text("Must change password")
    login(D, "meera.i", bulk_pw); D.wait_for_selector("#pw1")
    dctx.close()
    ok("reactivated user can sign in")
    # cannot deactivate yourself
    user_row(A, "admin").locator("[data-menu-open]").click()
    expect(A.locator(".adm-pop button", has_text="Deactivate")).to_be_disabled()
    A.keyboard.press("Escape")
    ok("self-deactivate disabled")
    # filters
    A.locator("[data-role=reviewer]").click()
    expect(A.locator(".adm-people-table tbody tr")).to_have_count(2)
    A.locator("[data-role='']").click()
    A.fill("[data-q]", "kabir"); A.wait_for_timeout(300)
    expect(A.locator(".adm-people-table tbody tr")).to_have_count(1)
    A.fill("[data-q]", "")
    A.select_option("[data-status]", "must_change"); A.wait_for_timeout(200)
    shot(A, "people")
    A.select_option("[data-status]", "")
    ok("role, search and status filters")
    # reset attempts dialog
    row_menu(A, "aanya.sharma", "Reset attempts")
    A.wait_for_selector(".adm-radio-list")
    A.locator(".adm-radio-list input").first.check()
    A.locator(".modal-foot [data-go]").click()
    expect(A.locator(".adm-radio-list")).to_have_count(0)
    ok("reset attempts")

    print("8. curriculum: new tier stardust with modules")
    nav(A, "admin/curriculum"); A.wait_for_selector(".adm-tier")
    A.click("[data-add-tier]")
    dlg = A.locator(".modal-backdrop").last
    dlg.locator("[name=name]").fill("Stardust")
    assert dlg.locator("[name=id]").input_value() == "stardust"
    dlg.locator("[name=position]").fill("1")
    dlg.locator("[name=tagline]").fill("First steps into research")
    dlg.locator("[name=pass_stars]").fill("6")
    dlg.locator(".modal-foot .btn-primary").click()
    A.wait_for_selector(".adm-tier.selected:has-text('Stardust')")
    ok("tier created and selected")
    # info module
    A.click("a:has-text('Add module')")
    A.wait_for_selector(".adm-editor")
    A.locator(".adm-seg label", has_text="Info page").click()
    A.fill("[data-f=code]", "WELCOME"); A.fill("[data-f=title]", "Welcome to Stardust")
    A.fill("[data-f=summary]", "How Stardust works.")
    sec = A.locator(".adm-sec").first
    sec.locator("[data-sf=key]").fill("overview"); sec.locator("[data-sf=title]").fill("Overview")
    sec.locator("[data-sf=src]").fill("Welcome to **Stardust**. Read this first.")
    expect(A.locator("#ed-rubric")).to_be_hidden()
    A.locator(".adm-savebar [data-save]").click()
    A.wait_for_function("location.hash === '#/admin/curriculum/module/stardust.WELCOME'")
    ok("info module created")
    # full module
    nav(A, "admin/curriculum/new/stardust"); A.wait_for_selector(".adm-editor")
    A.fill("[data-f=code]", "S1"); A.fill("[data-f=title]", "Asking Good Questions"); A.fill("[data-f=arc]", "Arc I")
    A.fill("[data-f=summary]", "Turn a curiosity into a question you can investigate.")
    A.fill("[data-f=stars_available]", "3")
    A.click("[data-add-meta]")
    A.locator("[data-mf=label]").last.fill("Time"); A.locator("[data-mf=value]").last.fill("About 3 hours")
    sec = A.locator(".adm-sec").first
    sec.locator("[data-sf=key]").fill("lesson")
    sec.locator("[data-sf=title]").fill("Core lesson")
    md = ("## Good questions\n\nA **good** question is *specific* and [testable](https://example.org/a_b).\n\n"
          "- Narrow\n- Answerable\n  - with data\n\n1. Observe\n2. Ask\n\n> Curiosity first.\n\n"
          "| Weak | Strong |\n|---|---|\n| Why is the sky blue? | How does haze change sky colour in Pune? |\n\n`code` and video https://www.youtube.com/watch?v=abc")
    sec.locator("[data-sf=src]").fill(md)
    A.wait_for_timeout(300)
    prev = sec.locator("[data-prev]")
    expect(prev.locator("h2")).to_have_text("Good questions")
    expect(prev.locator("table")).to_have_count(1)
    expect(prev.locator("ul ul li")).to_have_text("with data")
    expect(prev.locator("a[href='https://example.org/a_b']")).to_have_count(1)
    ok("markdown live preview renders headings, lists, tables, links")
    # staff section in HTML mode
    A.click("[data-add-sec]")
    sec2 = A.locator(".adm-sec").nth(1)
    sec2.locator("[data-sf=key]").fill("reviewer_notes")
    expect(sec2.locator("[data-sf=audience]")).to_have_value("staff")
    sec2.locator(".adm-seg label", has_text="Edit as HTML").click()
    sec2.locator("[data-sf=src]").fill("<p>Look for a <strong>measurable</strong> variable.</p>")
    # rubric with 2 criteria
    for i, name in enumerate(["Question clarity", "Feasibility"]):
        A.click("[data-add-crit]")
        c = A.locator(".adm-crit").nth(i)
        c.locator("[data-cname]").fill(name)
        for k in range(4): c.locator(f"[data-clevel='{k}']").fill(f"{name} level {k}")
    expect(A.locator("[data-dirty]")).to_be_visible()
    shot(A, "module_editor")
    A.locator(".adm-savebar [data-save]").click()
    A.wait_for_function("location.hash === '#/admin/curriculum/module/stardust.S1'")
    A.wait_for_selector(".adm-editor")
    mod = P.rpc(P.login("admin", "admin-pass-123"), "admin_get_module", {"id": "stardust.S1"})
    assert len(mod["rubric"]["criteria"]) == 2 and mod["rubric"]["criteria"][1]["levels"][3] == "Feasibility level 3"
    assert "<table>" in mod["sections"][0]["html"] and mod["sections"][0]["md"].startswith("## Good")
    assert mod["sections"][1]["audience"] == "staff" and "md" not in mod["sections"][1]
    assert mod["meta"] == [{"label": "Time", "value": "About 3 hours"}]
    expect(A.locator(".adm-sec").first.locator(".adm-sec-mode")).to_have_text("Markdown")
    ok("module saved with markdown section (html + md source), staff html section, 2-criterion rubric")
    # html -> markdown conversion of the staff section
    A.locator(".adm-sec").nth(1).locator("[data-toggle]").click()
    A.locator(".adm-sec").nth(1).locator(".adm-seg label", has_text="Write in Markdown").click()
    confirm(A, "Convert")
    expect(A.locator(".adm-sec").nth(1).locator("[data-sf=src]")).to_have_value("Look for a **measurable** variable.")
    ok("HTML to Markdown conversion")
    # preview
    A.click("[data-preview]")
    pv = A.locator(".adm-preview-modal")
    expect(pv.locator(".adm-pv-sec")).to_have_count(1)
    expect(pv.locator(".video-card")).to_have_count(1)
    shot(A, "student_preview", full=False)
    pv.locator("[data-staff]").check()
    expect(pv.locator(".adm-pv-sec")).to_have_count(2)
    pv.locator(".modal-foot button").click()
    ok("preview as student (staff sections hidden unless toggled)")
    # leaving with unsaved change asks first
    A.locator("a.back").click()
    confirm(A, "Leave without saving")
    A.wait_for_selector(".adm-mod-table")
    # reorder: S1 up above WELCOME
    expect(A.locator(".adm-mod-table tbody tr").first).to_contain_text("WELCOME")
    A.locator("tr[data-id='stardust.S1'] [data-up]").click()
    A.wait_for_timeout(800)
    expect(A.locator(".adm-mod-table tbody tr").first).to_contain_text("S1")
    cur = P.rpc(P.login("admin", "admin-pass-123"), "list_curriculum", {"tier_id": "stardust"})
    assert [m["code"] for m in sorted(cur["modules"], key=lambda m: m["position"])] == ["S1", "WELCOME"], cur
    A.locator("tr[data-id='stardust.S1'] [data-down]").click()
    A.wait_for_timeout(800)
    expect(A.locator(".adm-mod-table tbody tr").first).to_contain_text("WELCOME")
    shot(A, "curriculum")
    ok("reorder up and down")
    # delete tier with modules but no students works only after confirm; try deleting constellation (has students): server error
    A.locator("[data-tier-menu=constellation]").click()
    A.locator(".adm-pop button", has_text="Delete tier").click(); confirm(A, "Delete tier")
    expect(A.locator(".modal-backdrop .notice.danger")).to_contain_text("Move the students")
    A.locator(".modal-backdrop .modal-foot button").click()
    ok("tier delete shows server error")

    print("9. move student into stardust; student sees it via API")
    nav(A, "admin/users"); wait_table(A)
    row_menu(A, "aanya.sharma", "Edit details")
    dlg = A.locator(".modal-backdrop").last
    dlg.locator("[name=tier_id]").select_option("stardust")
    dlg.locator(".modal-foot .btn-primary").click()
    expect(A.locator(".modal-backdrop").last).to_contain_text("progress")
    shot(A, "move_tier_confirm", full=False)
    confirm(A, "Move")
    A.wait_for_timeout(600)
    expect(A.locator("tr", has_text="aanya.sharma").locator("td[data-label=Tier]")).to_have_text("Stardust")
    st = P.login("aanya.sharma", "aanya-pass-123")
    ov = P.rpc(st, "student_overview")
    assert ov["tier"]["id"] == "stardust", ov["tier"]
    assert [m["code"] for m in ov["modules"]] == ["WELCOME", "S1"], ov["modules"]
    m1 = P.rpc(st, "get_module", {"module_id": "stardust.S1"})
    keys = [s["key"] for s in m1.get("sections", m1.get("module", {}).get("sections", []))]
    assert "reviewer_notes" not in keys, keys
    ok("student_overview shows Stardust modules; staff section hidden from student")

    print("10. safeguarding")
    sid = psql("select id from profiles where username='kabir.rao'")
    psql(f"insert into safeguarding_alerts(student_id, excerpt) values ('{sid}', 'I feel like nobody would notice if I disappeared')")
    nav(A, "admin"); A.wait_for_selector(".adm-stats")
    expect(A.locator(".adm-stat.alert", has_text="Safeguarding alerts")).to_have_count(1)
    shot(A, "overview")
    A.locator(".adm-stat", has_text="Safeguarding alerts").click()
    A.wait_for_selector(".adm-alert.open")
    shot(A, "safeguarding_open")
    A.click("[data-resolve]")
    dlg = A.locator(".modal-backdrop").last
    dlg.locator("[data-note]").fill("Called guardian at 4 pm and informed the Safeguarding Lead. Student is safe.")
    dlg.locator(".modal-foot .btn-primary").click()
    expect(dlg.locator(".form-error")).to_contain_text("Confirm")
    dlg.locator("[data-confirm]").check()
    dlg.locator(".modal-foot .btn-primary").click()
    expect(A.locator(".adm-alert.open")).to_have_count(0)
    A.locator("[data-tab=resolved]").click()
    expect(A.locator(".adm-note")).to_contain_text("Called guardian")
    shot(A, "safeguarding_resolved")
    ok("alert resolved with note")

    print("11. settings and audit")
    nav(A, "admin/settings"); A.wait_for_selector("[data-settings]")
    A.fill("[name=copilot_daily_limit]", "25"); A.fill("[name=max_attempts]", "4"); A.fill("[name=program_name]", "Primora Research Lab")
    A.click("[data-settings] button[type=submit]")
    expect(A.locator(".brand-name")).to_have_text("Primora Research Lab")
    s = P.rpc(P.login("admin", "admin-pass-123"), "admin_settings")
    assert s["copilot_daily_limit"] == 25 and s["max_attempts"] == 4 and s["program_name"] == "Primora Research Lab", s
    A.select_option("[data-action]", "create_user")
    expect(A.locator(".adm-audit tbody tr")).to_have_count(6)
    A.select_option("[data-action]", "")
    shot(A, "settings")
    ok("settings saved; audit filter")

    print("11b. people email column and storage page")
    nav(A, "admin/users"); A.wait_for_selector(".adm-people-table")
    assert A.locator(".adm-people-table th", has_text="Email").count() == 1
    A.click(".mainnav a:has-text('Storage')"); A.wait_for_selector("[data-meter=database]")
    expect(A.locator(".adm-free-note")).to_contain_text("1 GB of files")
    ok("email column; storage page reachable from nav")

    print("12. responsive screenshots")
    mctx, M = new_page(browser, 390, 844)
    login(M, "admin", "admin-pass-123"); M.wait_for_selector(".adm-stats")
    shot(M, "m_overview")
    M.goto(B + "/#/admin/users"); M.wait_for_selector(".adm-people-table"); shot(M, "m_people")
    M.goto(B + "/#/admin/curriculum?tier=stardust"); M.wait_for_selector(".adm-mod-table"); shot(M, "m_curriculum")
    M.goto(B + "/#/admin/curriculum/module/stardust.S1"); M.wait_for_selector(".adm-editor")
    M.locator(".adm-sec").first.locator("[data-toggle]").click(); shot(M, "m_editor")
    M.goto(B + "/#/admin/safeguarding"); M.wait_for_selector(".adm-guide"); shot(M, "m_safeguarding")
    M.goto(B + "/#/admin/settings"); M.wait_for_selector(".adm-audit"); shot(M, "m_settings")
    M.goto(B + "/#/admin/storage"); M.wait_for_selector("[data-meter=files]"); shot(M, "m_storage")
    for r in ["admin", "admin/users", "admin/storage"]:
        M.goto(B + "/#/" + r); M.wait_for_selector(".page-head")
        sw = M.evaluate("document.documentElement.scrollWidth"); assert sw <= 391, f"{r} horizontal overflow {sw}"
    M.click(".nav-toggle"); expect(M.locator(".mainnav a", has_text="Storage")).to_be_visible(); shot(M, "m_nav", full=False)
    mctx.close()
    ok("mobile screenshots")
    browser.close()

# Expected: 403 when the deactivated user tries to sign in, 400 when deleting a tier that still has students.
expected = lambda e: ("#/login" in e and "403" in e) or ("#/admin/curriculum" in e and "400" in e)
real = [e for e in errors if "fonts.g" not in e and "ERR_TUNNEL" not in e and "ERR_NAME" not in e and not expected(e)]
print(f"\n{ok_count} checks passed. Console errors: {real if real else 'none'}")
if real: sys.exit(1)
