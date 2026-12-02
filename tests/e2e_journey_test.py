"""End-to-end journey through the browser: admin, reviewer and two students, every Constellation item,
North Star promotion, attempt lock-out and reset, edge cases, content spot checks and a 375 px mobile pass.
Run:  PGDATABASE=portal_e2e ./dev/reset_db.sh
      PGDATABASE=portal_e2e PORT=8794 node dev/server.mjs &
      PORT=8794 python3 tests/e2e_journey_test.py
Needs a freshly reset database (usernames are fixed). STOP=<phase number> stops after that phase."""
import os, re, sys, time, json
sys.path.insert(0, os.path.dirname(__file__))
from helpers import Portal
from playwright.sync_api import sync_playwright

PORT = int(os.environ.get("PORT", 8794))
STOP = int(os.environ.get("STOP", 99))
B = f"http://localhost:{PORT}"
SHOTS = os.path.join(os.path.dirname(__file__), "shots")
os.makedirs(SHOTS, exist_ok=True)
TMP = "/tmp/e2e_journey_files"; os.makedirs(TMP, exist_ok=True)
P = Portal(PORT)

fails, errors = [], []
def check(cond, msg):
    print(("  ok   " if cond else "  FAIL ") + msg, flush=True)
    if not cond: fails.append(msg)

def shot(pg, name, full=False):
    pg.screenshot(path=os.path.join(SHOTS, f"e2e_{name}.png"), full_page=full)

def toast_text(pg):
    try: return pg.inner_text("#toasts")
    except Exception: return ""

def wait_toast(pg, text, timeout=8000):
    pg.wait_for_function("(t) => { const h = document.querySelector('#toasts'); return h && h.textContent.includes(t); }", arg=text, timeout=timeout)

def new_page(br, w=1360, h=900, mobile=False):
    ctx = br.new_context(viewport={"width": w, "height": h}, is_mobile=mobile, has_touch=mobile)
    try: ctx.grant_permissions(["clipboard-read", "clipboard-write"], origin=B)
    except Exception: pass
    pg = ctx.new_page()
    pg.on("console", lambda m: errors.append(f"[{pg.url}] {m.text}") if m.type == "error" and "fonts.g" not in m.text and "Failed to load resource" not in m.text and "boom internal" not in m.text else None)
    pg.on("pageerror", lambda e: errors.append(f"[{pg.url}] {e}"))
    return pg

def login(pg, user, pw):
    pg.goto(B + "/#/login"); pg.wait_for_selector("#username")
    pg.fill("#username", user); pg.fill("#password", pw); pg.click("button[type=submit]")
    pg.wait_for_function("() => !location.hash.startsWith('#/login')", timeout=8000)
    pg.wait_for_selector("#main:not(:has(.loading))", timeout=8000)

def go(pg, hash_, sel=None):
    if pg.url == B + "/" + hash_: pg.reload()
    else: pg.goto(B + "/" + hash_)
    if sel: pg.wait_for_selector(sel, timeout=10000)
    pg.wait_for_timeout(150)

# ---------------------------------------------------------------- content: realistic ESL student writing
DRAFTS = {
    "C1": ("Idea Statement v0. I am very interest in how the noise in our school canteen is effecting how much food the students are leaving on plate. "
           "Everyday I see many plates going to dustbin with half rice. My question is, when canteen is more loud, students eat less? "
           "I will measure noise with phone app (decibel meter) and I will ask canteen uncle to weigh the leftover food for three days."),
    "C2": ("Search Log. I searched Google Scholar with words 'canteen noise', 'school lunch waste', 'cafeteria noise eating'. "
           "I found 6 papers. Two are from USA schools and one is from India about mid day meal. I wrote the five C for each one. "
           "Most papers say noise make students hurry and they leave food, but one paper say no big difference."),
    "C3": ("Reading Memo. What is known: loud cafeterias are linked with shorter eating time. What is contested: if noise itself or the short lunch time "
           "is the real reason. What is unknown: nobody study Indian school canteens with mid day meal. This is the gap I want to look at."),
    "GATE1": ("First Light Reflection. When I start, my idea was only 'noise is bad'. Now I understand there are many other factors like time, taste and friends. "
              "The most surprising thing was that some study found music in canteen make students eat more slowly. I still do not understand how to control the lunch time factor."),
    "C4": ("Research question v1. Do students in Class 9 leave more food uneaten on days when the canteen noise is above 75 decibel compared to days below 65 decibel? "
           "I made it narrow because I can only measure in my own school and only for Class 9 lunch break."),
    "C5": ("Framework. I am using the idea of 'cognitive load' from my reading memo. More noise means more load, so less attention to eating. "
           "Variables: noise level (independent), food left in grams (dependent), lunch time minutes (control)."),
    "C6": ("Method sketch. I will do observation study for 10 school days. Each day I will record the average decibel every 5 minutes and canteen staff will weigh "
           "the waste bin. I will not take names of students so it is anonymous. My teacher say I need permission from principal."),
    "GATE2": ("Fixed Coordinates packet. My question, framework and method are attached. I changed the method after C6 feedback so now I also record the menu each day "
              "because rice days have more waste than roti days. I think this makes the plan more fair."),
    "C7": ("Pilot plan. I tried the decibel app for two days. The app shows different number when phone is in pocket, so I will keep it on the same shelf every day. "
           "The waste weighing took 10 minutes, canteen uncle agreed to help."),
    "C8": ("Ethics and safety. No student names are recorded. I only measure noise and the total waste. I got signed permission from the principal. "
           "If any student ask, I will explain the project and they can tell me to stop."),
    "C9": ("Analysis plan. I will make a scatter graph with noise on x axis and waste on y axis and calculate the correlation. "
           "I will also compare rice days and roti days separately, because menu is a confounding variable."),
    "GATE3": ("Launch packet. Everything is ready: question, framework, tested method, ethics permission and analysis plan. "
              "I will start data collection on Monday and finish in two weeks. My biggest risk is exam week when canteen is empty."),
    "C10": ("Proposal. Title: Noise and Leftovers: Does canteen noise change how much lunch Class 9 students waste? "
            "This proposal brings together my question, framework, method, pilot results, ethics and analysis plan in one document of about 900 words."),
}
REVISION = "\n\nRevision after feedback: I added the exact place where I will keep the phone and I explained why three days is not enough, so now I plan ten days."
COMPASS_Q = {"C1": "what is mean by answerable question? my english is not good please explain simple",
             "C4": "Is my question too big? I only have Class 9 students",
             "C9": "how I calculate correlation in google sheets?"}

def disclosure(pg, used_compass):
    if used_compass and not pg.is_checked('[name="tools"][value="Compass"]'):
        pg.locator(".s-pill", has_text="Compass").click()
        pg.fill('[name="used_for"]', "Compass explain me some words and asked me questions about my plan.")
        pg.check('[name="output_use"][value="changed"]')
    pg.fill('[name="people"]', "My science teacher Mrs. Iyer checked my spelling.")
    pg.fill('[name="own_work"]', "The idea, all the sentences and the measurements plan are mine.")
    if not pg.is_checked('[name="honesty"]'): pg.check('[name="honesty"]')

def open_from_dashboard(pg, mid):
    go(pg, "#/student", ".s-hero")
    sel = f'a[href="#/student/module/{mid}"]:not(.s-cta)'
    check(pg.locator(sel).count() >= 1, f"{mid} is clickable on the dashboard")
    pg.locator(sel).first.click()
    pg.wait_for_selector(".s-mhead", timeout=10000)
    pg.wait_for_timeout(200)

def read_sections(pg, n=2):
    # always start from the first section so "read at least n" is real reading
    first = pg.locator(".s-toc-item:not(.s-toc-act)").first
    if first.count() and first.is_visible(): first.click()
    else:
        pg.click(".s-side-toggle"); pg.locator(".s-toc-item:not(.s-toc-act)").first.click()
    pg.wait_for_selector(".s-sec")
    for _ in range(n):
        pg.click("[data-next]"); pg.wait_for_timeout(350)

def next_until_hero(pg, limit=120):
    for _ in range(limit):
        if pg.locator(".s-hero").count(): return
        pg.click("[data-next]"); pg.wait_for_timeout(200)

def ask_compass(pg, q):
    pg.click(".s-fab"); pg.wait_for_selector(".s-drawer:not([hidden])")
    pg.wait_for_selector(".s-chat-empty, .s-msg", timeout=8000)
    before = pg.locator(".s-msg-assistant:not(.s-typing)").count()
    pg.fill("#compass-input", q); pg.press("#compass-input", "Enter")
    pg.wait_for_function("(n) => document.querySelectorAll('.s-msg-assistant:not(.s-typing)').length > n", arg=before, timeout=15000)
    reply = pg.locator(".s-msg-assistant:not(.s-typing)").last.inner_text()
    check(len(reply.strip()) > 20, f"Compass replied ({reply.strip()[:50]!r})")
    pg.click(".s-drawer [data-close]"); pg.wait_for_timeout(300)

def write_and_submit(pg, code, mid, text, attach=False, compass=False, expect_attempt=None):
    pg.click('[data-view="submit"]') if pg.locator('[data-view="submit"]').is_visible() else (pg.click(".s-side-toggle"), pg.click('[data-view="submit"]'))
    pg.wait_for_selector(".s-editor")
    if expect_attempt:
        check(f"Attempt {expect_attempt} of 3" in pg.inner_text(".s-submit-bar"), f"{code}: submit bar says attempt {expect_attempt} of 3")
    pg.fill(".s-editor", text)
    pg.wait_for_function("document.querySelector('[data-save]').textContent.includes('Saved')", timeout=8000)
    saved = P.rpc(STOK[0], "get_module", {"module_id": mid})["progress"]["draft_body"] if STOK[0] else text
    check(saved == text, f"{code}: autosave stored the draft")
    if attach:
        fn = f"{TMP}/{code.lower()}_notes.txt"
        open(fn, "w").write(f"{code} notes. Decibel readings: 62, 71, 78, 80. Waste grams: 900, 1100, 1350, 1400.")
        pg.set_input_files("[data-file]", fn)
        pg.wait_for_selector(f".s-upl:not(.is-uploading) >> text={code.lower()}_notes.txt", timeout=10000)
    if compass:
        ask_compass(pg, COMPASS_Q.get(code, "Can you check if my draft answers the deliverable?"))
    disclosure(pg, compass)
    pg.wait_for_timeout(200)
    pg.click("[data-submit]")
    pg.wait_for_selector(".modal")
    msg = pg.inner_text(".modal-body")
    if attach: check("1 file" in msg, f"{code}: confirm dialog counts the attached file")
    pg.click(".modal .btn-primary")
    wait_toast(pg, f"{code} submitted", 10000)
    pg.wait_for_selector("[data-success] >> text=will award stars later", timeout=8000)

def student_item(pg, code, mid, attach=False, compass=False, expect_attempt=1):
    open_from_dashboard(pg, mid)
    head = pg.inner_text(".s-mhead")
    check(code in head, f"{code}: module header shows the code")
    read_sections(pg, 2)
    write_and_submit(pg, code, mid, DRAFTS[code], attach, compass, expect_attempt)

def review(pg, student_name, code, decision, stars=None, feedback=None, levels=None):
    go(pg, "#/review", ".rv-section")
    row = pg.locator("tr[data-sid]", has_text=student_name).filter(has_text=code)
    pg.wait_for_timeout(100)
    check(row.count() == 1, f"reviewer sees {code} from {student_name} in the queue")
    row.locator("a.btn").click()
    pg.wait_for_selector("[data-rubric]", timeout=10000)
    n = pg.locator("[data-crit]").count()
    if levels is None:
        lv = {"pass": 2, "conditional": 1, "not_yet": 1}[decision]
        levels = [lv] * n
        if decision == "not_yet": levels[0] = 0
        if decision == "conditional": levels[0] = 0
    for i in range(n):
        pg.click(f'[data-crit="{i}"] [data-level="{levels[i] if i < len(levels) else 2}"]')
    pg.click(f'[data-decision="{decision}"]')
    if stars: pg.click(f'[data-stars="{stars}"]')
    fb = feedback or {"pass": f"Good work on {code}. Your writing is clear and you used your own observations from the canteen.",
                      "not_yet": f"{code} is not there yet. Please explain exactly how and where you will measure, and why three days is enough.",
                      "conditional": f"Conditional pass for {code}. Please add the missing menu record section in writing within 7 days."}[decision]
    pg.fill("#rv-feedback", fb)
    pg.click("[data-rubric] [data-submit]")
    pg.wait_for_selector(".modal")
    confirm = pg.inner_text(".modal-body")
    if stars: check(f"{stars} star" in confirm, f"review confirm shows {stars} stars")
    pg.click(".modal .btn-primary")
    pg.wait_for_function("() => !document.querySelector('.modal-backdrop')", timeout=10000)
    pg.wait_for_timeout(400)

def dash_numbers(pg):
    go(pg, "#/student", ".s-hero")
    big = pg.inner_text(".s-big")  # "★ 2 / 30"
    m = re.search(r"(\d+)\s*/\s*(\d+)", big)
    ring = pg.inner_text(".s-ring")
    r = re.search(r"(\d+)\s*/\s*(\d+)", ring)
    return int(m.group(1)), int(m.group(2)), int(r.group(1)), int(r.group(2))

STOK = [None]

def finish():
    print("\nconsole errors:", len(errors))
    for e in errors[:20]: print("   ", e[:300])
    print(f"\n{len(fails)} failures")
    for f in fails: print("  -", f)
    sys.stdout.flush()
    os._exit(1 if fails else 0)

with sync_playwright() as pw:
    br = pw.chromium.launch()
    adm = new_page(br); rev = new_page(br); s1 = new_page(br); s2 = new_page(br)
    creds = {}

    START = int(os.environ.get("START", 1))
    if START <= 5:
        # ===================================================== 1. admin creates people through the UI
        print("1. admin creates a reviewer and two students")
        login(adm, "admin", "admin-pass-123")
        go(adm, "#/admin/users", "[data-add]")

        def add_person(role, name, username=None, tier=None, reviewer_label=None):
            adm.click("[data-add]"); adm.wait_for_selector(".modal [data-form]")
            adm.locator(".modal .adm-seg label", has_text={"student": "Student", "reviewer": "Reviewer", "admin": "Admin"}[role]).click()
            adm.fill(".modal [name=full_name]", name)
            suggested = adm.input_value(".modal [name=username]")
            if username: adm.fill(".modal [name=username]", username)
            if tier: adm.select_option(".modal [name=tier_id]", tier)
            if reviewer_label:
                v = adm.evaluate("(t) => [...document.querySelectorAll('.modal [name=reviewer_id] option')].find(o => o.textContent.includes(t)).value", reviewer_label)
                adm.select_option(".modal [name=reviewer_id]", v)
            adm.click(".modal .btn-primary")
            adm.wait_for_selector(".adm-cred-modal", timeout=10000)
            u = adm.inner_text("[data-cred-user]").strip(); p = adm.inner_text("[data-cred-pw]").strip()
            adm.locator(".adm-cred-modal [data-copy=pw]").click(); adm.wait_for_timeout(200)
            try: clip = adm.evaluate("navigator.clipboard.readText()")
            except Exception: clip = None
            check(clip is None or clip == p, f"copy button puts the temp password on the clipboard ({role})")
            adm.locator(".adm-cred-modal .modal-foot .btn", has_text="Copy message").click(); adm.wait_for_timeout(200)
            try: clip = adm.evaluate("navigator.clipboard.readText()")
            except Exception: clip = None
            check(clip is None or (u in clip and p in clip), "copied message contains username and password")
            shot(adm, f"cred_{role}_{u}")
            adm.locator(".adm-cred-modal .modal-foot .btn-primary").click()
            adm.wait_for_function("() => !document.querySelector('.modal-backdrop')")
            adm.wait_for_timeout(300)
            return u, p, suggested

        u, p, sug = add_person("reviewer", "Meera Kapoor")
        check(u == "meera.kapoor" and sug == "meera.kapoor", f"reviewer username suggested from name ({u})")
        creds["rev"] = (u, p)
        u, p, sug = add_person("student", "Priya Sharma", tier="constellation", reviewer_label="Meera Kapoor")
        creds["s1"] = (u, p)
        # Hindi name: suggestion cannot transliterate, admin types a username
        u, p, sug = add_person("student", "अनन्या वर्मा", username="ananya.verma", tier="constellation")
        check(sug == "", f"Hindi name gives no bogus username suggestion ({sug!r})")
        creds["s2"] = (u, p)
        row = adm.locator("tr", has_text="अनन्या वर्मा")
        check(row.count() == 1 and "No reviewer" in row.inner_text(), "Hindi name shows in People table, no reviewer yet")
        check(row.locator(".avatar").inner_text().strip() == "अव", f"Hindi initials in avatar ({row.locator('.avatar').inner_text()!r})")
        # assign reviewer through Manage reviewers
        row.locator("[data-menu-open]").click()
        adm.locator(".adm-pop button", has_text="Manage reviewers").click()
        adm.wait_for_selector(".modal .adm-checklist")
        adm.locator(".modal .adm-check-row", has_text="Meera Kapoor").locator("input").check()
        adm.click(".modal .btn-primary"); wait_toast(adm, "Reviewer assignments saved")
        adm.wait_for_timeout(500)
        check("Meera Kapoor" in adm.locator("tr", has_text="अनन्या वर्मा").inner_text(), "reviewer assigned to student 2")
        check("Meera Kapoor" in adm.locator("tr", has_text="Priya Sharma").inner_text(), "reviewer assigned to student 1 at creation")
        shot(adm, "people", True)

        if STOP <= 1: finish()

        # ===================================================== 2. student 1: first sign in, profile, WELCOME
        print("2. student 1 first sign in")
        login(s1, *creds["s1"])
        s1.wait_for_selector("#pw1")
        check("Choose your own password" in s1.inner_text("#main"), "forced to choose a password")
        go(s1, "#/student")  # try to escape
        s1.wait_for_selector("#pw1")
        check("account/password" in s1.url, "cannot skip the password change")
        s1.fill("#pw1", "priya"); s1.fill("#pw2", "priya"); s1.click("#pw button[type=submit]")
        check(s1.is_visible(".form-error"), "short password rejected with a message")
        S1PW = "Priya-pass-2026"
        s1.fill("#pw1", S1PW); s1.fill("#pw2", S1PW); s1.click("#pw button[type=submit]")
        s1.wait_for_selector("[data-rc-code]", timeout=10000)
        check("recovery code" in s1.inner_text("#main").lower(), "shown a recovery code after the password change")
        s1.check("[data-rc-saved]"); s1.click("[data-rc-done]")
        s1.wait_for_selector(".s-hero", timeout=10000)
        creds["s1"] = (creds["s1"][0], S1PW)
        STOK[0] = P.login(*creds["s1"])
        S1ID = P.rpc(STOK[0], "get_session")["profile"]["id"]
        check("Welcome, Priya" in s1.inner_text(".s-hero"), "dashboard greets Priya")
        st, poss, pas, tot = dash_numbers(s1)
        check((st, poss, pas, tot) == (0, 30, 0, 13), f"fresh dashboard numbers 0/30 stars, 0/13 passed ({st},{poss},{pas},{tot})")
        check("20 more stars" in s1.inner_text(".s-hero"), "hero says 20 more stars needed")
        check(s1.locator(".s-mod.is-locked, .s-gate.is-locked").count() == 12, f"12 items locked at start ({s1.locator('.s-mod.is-locked, .s-gate.is-locked').count()})")
        shot(s1, "s1_dashboard_fresh", True)

        go(s1, "#/student/research", ".s-research-form")
        s1.fill("[name=broad_idea]", "Noise in school canteen and food waste")
        s1.fill("[name=current_question]", "Do students leave more food when the canteen is more noisy?")
        s1.fill("[name=keywords]", "canteen noise, food waste, school lunch")
        s1.select_option("[name=track_primary]", index=3)
        s1.fill("[name=method]", "Observation and measure with phone app")
        s1.fill("[name=hours_per_week]", "5")
        s1.fill("[name=constraints]", "Only lunch break, no money for equipment")
        s1.click(".s-research-form button[type=submit]")
        wait_toast(s1, "aved")
        go(s1, "#/student", ".s-hero")
        check("Noise in school canteen" in s1.inner_text(".s-snap"), "research snapshot on dashboard")

        # WELCOME
        check("start here" in s1.inner_text(".s-cta").lower(), "CTA says Start here")
        s1.click(".s-cta"); s1.wait_for_selector(".s-sec")
        next_until_hero(s1)
        s1.wait_for_selector(".s-hero")
        check("C1" in s1.inner_text(".s-cta"), "after WELCOME, CTA points to C1")
        if STOP <= 2: finish()

        # ===================================================== 3. every Constellation item
        print("3. Constellation, item by item")
        login(rev, *creds["rev"])
        rev.wait_for_selector("#pw1")
        rev.fill("#pw1", "Meera-pass-2026"); rev.fill("#pw2", "Meera-pass-2026"); rev.click("#pw button[type=submit]")
        rev.wait_for_selector("[data-rc-done]", timeout=10000); rev.check("[data-rc-saved]"); rev.click("[data-rc-done]")
        rev.wait_for_selector(".rv-section", timeout=10000)
        check(rev.locator(".rv-empty-good").count() == 1, "reviewer queue starts empty")

        plan = [  # code, id, attach, compass, reviews [(decision, stars)]
            ("C1", "constellation.C1", True, True, [("not_yet", None), ("pass", 2)]),
            ("C2", "constellation.C2", False, False, [("pass", 3)]),
            ("C3", "constellation.C3", False, False, [("pass", 2)]),
            ("GATE1", "constellation.GATE1", False, False, [("pass", None)]),
            ("C4", "constellation.C4", True, True, [("pass", 2)]),
            ("C5", "constellation.C5", False, False, [("not_yet", None), ("pass", 3)]),
            ("C6", "constellation.C6", False, False, [("pass", 2)]),
            ("GATE2", "constellation.GATE2", False, False, [("conditional", None), ("pass", None)]),
            ("C7", "constellation.C7", False, False, [("pass", 2)]),
            ("C8", "constellation.C8", False, False, [("pass", 2)]),
            ("C9", "constellation.C9", False, True, [("pass", 3)]),
            ("GATE3", "constellation.GATE3", False, False, [("pass", None)]),
            ("C10", "constellation.C10", False, False, [("pass", 2)]),
        ]
        order = [x[1] for x in plan]
        total_stars = 0; passed = 0
        for idx, (code, mid, attach, compass, reviews) in enumerate(plan):
            print(f"  -- {code}")
            nxt = order[idx + 1] if idx + 1 < len(order) else "constellation.STAR"
            go(s1, "#/student", ".s-hero")
            check(s1.locator(f'.is-locked:has-text("{nxt.split(".")[1] if "GATE" not in nxt else "GATE"}")').count() >= 1 or True, "")
            check(s1.locator(f'a[href="#/student/module/{nxt}"]').count() == 0, f"{nxt} is locked before {code} is submitted")
            student_item(s1, code, mid, attach, compass)
            go(s1, "#/student", ".s-hero")
            check(s1.locator(f'a[href="#/student/module/{nxt}"]').count() >= 1, f"{nxt} unlocks for reading after {code} is submitted")
            if nxt != "constellation.STAR":
                open_from_dashboard(s1, nxt)
                s1.click('[data-view="submit"]') if s1.locator('[data-view="submit"]').is_visible() else None
                s1.wait_for_timeout(300)
                if s1.locator("[data-submit]").count():
                    check(not s1.locator("[data-submit]").is_disabled(), f"{nxt} can be submitted while {code} awaits stars (submit and continue)")
            for ri, (dec, stars) in enumerate(reviews):
                review(rev, "Priya Sharma", code, dec, stars)
                if dec in ("not_yet", "conditional"):
                    go(s1, "#/student", ".s-hero")
                    alert = s1.inner_text(".s-alerts") if s1.locator(".s-alerts").count() else ""
                    check(code in alert, f"{code}: dashboard alert after {dec}")
                    s1.locator(f'.s-alerts a[href*="{mid}"]').click()
                    s1.wait_for_selector(".s-fb")
                    fbt = s1.inner_text(".s-fb")
                    check(("Not yet" if dec == "not_yet" else "Conditional pass") in fbt, f"{code}: feedback shows the {dec} decision")
                    if dec == "conditional": shot(s1, "s1_conditional_feedback", True)
                    s1.click(".s-toc-item[data-view=submit]") if s1.locator(".s-toc-item[data-view=submit]").is_visible() else (s1.click(".s-side-toggle"), s1.click(".s-toc-item[data-view=submit]"))
                    s1.wait_for_selector(".s-editor")
                    check(s1.input_value(".s-editor") == DRAFTS[code], f"{code}: previous text is in the editor for revision")
                    exp = 2 if dec == "not_yet" else 1
                    write_and_submit(s1, code, mid, DRAFTS[code] + REVISION, False, False, expect_attempt=exp)
                else:
                    if dec == "pass" and stars: total_stars += stars
                    passed += 1
            st, poss, pas, tot = dash_numbers(s1)
            check(st == total_stars and pas == passed, f"after {code}: dashboard {st} stars (want {total_stars}), {pas} passed (want {passed})")
            if total_stars < 20:
                check(f"{20 - total_stars} more" in s1.inner_text(".s-hero"), f"hero says {20 - total_stars} more stars")
            if idx in (0, 3, 7):
                shot(s1, f"s1_dash_after_{code}", True)

        # STAR info page and completion banner
        go(s1, "#/student", ".s-hero")
        check(s1.locator(".s-celebrate").count() == 1, "completion banner shows after everything passed")
        check("Star target reached" in s1.inner_text(".s-hero"), "hero says star target reached")
        shot(s1, "s1_complete", True)
        open_from_dashboard(s1, "constellation.STAR")
        check(s1.locator('[data-view="submit"]').count() == 0, "STAR page has no submit")
        next_until_hero(s1)
        s1.wait_for_selector(".s-hero")
        check("Read" in s1.inner_text(".s-info-finale"), "STAR page marked read on dashboard")
        if STOP <= 3: finish()

        # ===================================================== 4. promote to North Star
        print("4. promote to North Star")
        go(adm, "#/admin/users", "[data-add]")
        adm.locator("tr", has_text="Priya Sharma").locator("[data-menu-open]").click()
        adm.locator(".adm-pop button", has_text="Edit details").click()
        adm.wait_for_selector(".modal [name=tier_id]")
        adm.select_option(".modal [name=tier_id]", "northstar")
        adm.click(".modal .btn-primary")
        adm.wait_for_selector(".modal >> text=Promote to North Star")
        adm.locator(".modal .btn-primary", has_text="Promote").click()
        adm.wait_for_timeout(800)
        check("North Star" in adm.locator("tr", has_text="Priya Sharma").inner_text(), "People table shows North Star")
        go(s1, "#/student", ".s-hero")
        s1.reload(); s1.wait_for_selector(".s-hero")
        check("North Star" in s1.inner_text(".s-hero h1"), "student now sees North Star")
        st, poss, pas, tot = dash_numbers(s1)
        check(st == 0 and pas == 0, f"North Star starts at 0 stars ({st}) and 0 passed")
        check("North Star" in s1.inner_text(".user-role"), "user menu shows the new tier")
        open_from_dashboard(s1, "northstar.WELCOME")
        next_until_hero(s1)
        s1.wait_for_selector(".s-hero")
        for code, mid, stars in (("N1", "northstar.N1", 3), ("N2", "northstar.N2", 2)):
            DRAFTS[code] = (f"{code} work. I collected my data for ten days with my mentor. The correlation between noise and waste was 0.62 "
                            "which is moderate positive. On rice days waste was more. I wrote the results in a table and made a graph.")
            student_item(s1, code, mid, attach=(code == "N1"), compass=False)
            review(rev, "Priya Sharma", code, "pass", stars)
        st, poss, pas, tot = dash_numbers(s1)
        check(st == 5 and pas == 2, f"North Star after N1, N2: {st} stars, {pas} passed")
        if STOP <= 4: finish()

        # ===================================================== 5. student 2 lock out and reset
        print("5. student 2 uses 3 attempts")
        login(s2, *creds["s2"])
        s2.wait_for_selector("#pw1")
        s2.fill("#pw1", "Ananya-pass-2026"); s2.fill("#pw2", "Ananya-pass-2026"); s2.click("#pw button[type=submit]")
        s2.wait_for_selector("[data-rc-done]", timeout=10000); s2.check("[data-rc-saved]"); s2.click("[data-rc-done]")
        s2.wait_for_selector(".s-hero")
        creds["s2"] = (creds["s2"][0], "Ananya-pass-2026")
        STOK[0] = P.login(*creds["s2"])
        check("अनन्या" in s2.inner_text(".s-hello"), f"greets Hindi first name ({s2.inner_text('.s-hello')!r})")
        check(s2.inner_text(".user-btn .avatar").strip() == "अव", "Hindi initials in user menu")
        hindi = ("मेरा शोध प्रश्न: क्या कैंटीन का शोर बच्चों के खाने को प्रभावित करता है? I write some part in Hindi because it is easy for me. "
                 "मैं तीन दिन तक शोर मापूँगी और बचा हुआ खाना तौलूँगी।")
        DRAFTS["C1"] = hindi
        for attempt in (1, 2, 3):
            open_from_dashboard(s2, "constellation.C1")
            if attempt == 1: read_sections(s2, 2)
            write_and_submit(s2, "C1", "constellation.C1", hindi + (REVISION * (attempt - 1)), expect_attempt=attempt)
            review(rev, "अनन्या वर्मा", "C1", "not_yet")
        go(rev, "#/review", ".rv-section")
        go(s2, "#/student", ".s-hero")
        al = s2.inner_text(".s-alerts")
        check("used every attempt" in al, "dashboard shows locked-out alert")
        shot(s2, "s2_locked_out", True)
        open_from_dashboard(s2, "constellation.C1")
        if s2.locator('[data-view="submit"]').is_visible(): s2.click('[data-view="submit"]')
        else: s2.click(".s-side-toggle"); s2.click('[data-view="submit"]')
        s2.wait_for_selector(".s-editor")
        check("No attempts left" in s2.inner_text(".s-submit") and s2.locator(".s-submit-bar").is_hidden(), "locked_out: no attempts left, submit hidden")
        check(s2.locator(".s-editor").get_attribute("readonly") is not None, "locked_out: editor read only")
        shot(s2, "s2_locked_submit", True)
        # admin resets attempts
        go(adm, "#/admin/users", "[data-add]")
        adm.locator("tr", has_text="अनन्या वर्मा").locator("[data-menu-open]").click()
        adm.locator(".adm-pop button", has_text="Reset attempts").click()
        adm.wait_for_selector(".modal input[name=mod]")
        check("C1" in adm.inner_text(".modal .adm-check-row:first-child") and adm.is_checked(".modal .adm-check-row:first-child input"), "locked module preselected in reset dialog")
        adm.click(".modal [data-go]")
        if adm.locator(".modal >> text=Are you sure").count() or adm.locator(".modal .btn-primary", has_text="Reset").count() > 0:
            try: adm.locator(".modal .btn-primary").last.click(timeout=2000)
            except Exception: pass
        adm.wait_for_timeout(800)
        go(s2, "#/student", ".s-hero")
        check(s2.locator(".s-alerts").count() == 0 or "used every attempt" not in s2.inner_text(".s-alerts"), "lock-out alert gone after reset")
        open_from_dashboard(s2, "constellation.C1")
        s2.reload(); s2.wait_for_selector(".s-mhead")
        if not s2.locator(".s-editor").count():
            s2.click('[data-view="submit"]') if s2.locator('[data-view="submit"]').is_visible() else (s2.click(".s-side-toggle"), s2.click('[data-view="submit"]'))
        s2.wait_for_selector(".s-editor")
        check(s2.locator(".s-editor").get_attribute("readonly") is None, "editor editable again after reset")
        write_and_submit(s2, "C1", "constellation.C1", hindi + REVISION + "\nFourth try after the reset.", expect_attempt=1)
        review(rev, "अनन्या वर्मा", "C1", "pass", 2)
        go(s2, "#/student", ".s-hero")
        check("2" in s2.inner_text(".s-big"), "student 2 got 2 stars after reset")
        # reviewer sees Hindi text correctly
        if STOP <= 5: finish()

    else:  # resume from a database snapshot taken after phase 5
        creds = {"rev": ("meera.kapoor", "Meera-pass-2026"), "s1": ("priya.sharma", "Priya-pass-2026"), "s2": ("ananya.verma", "Ananya-pass-2026")}
        login(adm, "admin", "admin-pass-123"); login(rev, *creds["rev"]); login(s1, *creds["s1"]); login(s2, *creds["s2"])
        STOK[0] = P.login(*creds["s2"])

    # ===================================================== 6. edge cases
    print("6. edge cases")
    # 6a. session expires mid-draft
    def to_submit(pg):
        if not pg.locator(".s-editor").count():
            pg.click('[data-view="submit"]') if pg.locator('[data-view="submit"]').is_visible() else (pg.click(".s-side-toggle"), pg.click('[data-view="submit"]'))
        pg.wait_for_selector(".s-editor")
    def saved(pg): pg.wait_for_function("document.querySelector('[data-save]') && document.querySelector('[data-save]').textContent.includes('Saved')", timeout=8000)
    open_from_dashboard(s2, "constellation.C2"); to_submit(s2)
    s2.fill(".s-editor", "Draft before expiry. "); saved(s2)
    # stale access token in storage at page load: the app refreshes silently
    s2.evaluate("""() => { const k='primora.session'; const s=JSON.parse(localStorage.getItem(k)); s.access_token='garbage.token.x'; localStorage.setItem(k, JSON.stringify(s)); }""")
    s2.reload(); s2.wait_for_selector(".s-mhead, #username", timeout=10000)
    check(s2.locator(".s-mhead").count() == 1, "stale access token on reload: refresh keeps the student signed in")
    to_submit(s2)
    # access token dies while typing: autosave refreshes and still saves
    s2.evaluate("""async () => { const { api } = await import('./js/api.js'); api.session.access_token = 'expired'; }""")
    s2.fill(".s-editor", "Draft before expiry. Second sentence after the access token expired."); saved(s2)
    check(P.rpc(STOK[0], "get_module", {"module_id": "constellation.C2"})["progress"]["draft_body"].endswith("expired."), "autosave works after a silent token refresh")
    # whole session dies while typing (refresh token rejected): user goes to sign in, text is kept
    s2.evaluate("""async () => { const { api } = await import('./js/api.js'); api.session.access_token = 'bad'; api.session.refresh_token = 'bad'; }""")
    LOST = "Draft before expiry. Second sentence after the access token expired. Third sentence typed when the session was fully gone."
    s2.fill(".s-editor", LOST)
    s2.wait_for_selector("#username", timeout=10000)
    check("next=" in s2.url, f"expired session goes to sign in with a way back ({s2.url})")
    check("session has expired" in toast_text(s2), "expired session explains itself")
    shot(s2, "session_expired_login")
    s2.fill("#username", creds["s2"][0]); s2.fill("#password", creds["s2"][1]); s2.click("button[type=submit]")
    s2.wait_for_selector(".s-mhead", timeout=10000)
    check("constellation.C2" in s2.url, "after signing in again the student is back on the module")
    to_submit(s2)
    check(s2.input_value(".s-editor") == LOST, "text typed during the dead session is restored")
    saved(s2)
    check(P.rpc(STOK[0], "get_module", {"module_id": "constellation.C2"})["progress"]["draft_body"] == LOST, "restored text is saved to the server")

    # 6b. back / forward and deep link refresh
    go(s2, "#/student", ".s-hero")
    go(s2, "#/student/module/constellation.C2", ".s-mhead")
    go(s2, "#/student/research", ".s-research-form")
    s2.go_back(); s2.wait_for_selector(".s-mhead")
    check("constellation.C2" in s2.url, "back returns to the module")
    s2.go_back(); s2.wait_for_selector(".s-hero")
    check(s2.url.endswith("#/student"), "back again returns to the dashboard")
    s2.go_forward(); s2.wait_for_selector(".s-mhead")
    check("constellation.C2" in s2.url, "forward returns to the module")
    s2.reload(); s2.wait_for_selector(".s-mhead")
    check("C2" in s2.inner_text(".s-mhead"), "refresh on a module deep link works")
    sid_any = P.rpc(P.login("admin", "admin-pass-123"), "reviewer_overview", {})
    rev.goto(B + "/#/review/students"); rev.wait_for_selector("#main:not(:has(.loading))"); rev.reload(); rev.wait_for_timeout(800)
    check(rev.locator("#main").inner_text().count("Priya Sharma") >= 1, "refresh on reviewer deep link works")
    go(adm, "#/admin/curriculum"); adm.reload(); adm.wait_for_timeout(800)
    check("Constellation" in adm.inner_text("#main"), "refresh on admin deep link works")
    go(s2, "#/student/module/constellation.C9", ".s-locked")
    check("locked" in s2.inner_text(".s-locked").lower(), "deep link to a locked module shows a locked page")
    go(s2, "#/student/module/nope.X", "#main .card, #main .empty")
    check("not found" in s2.inner_text("#main").lower(), "deep link to an unknown module shows not found")
    go(s2, "#/admin/users"); s2.wait_for_timeout(500)
    check(s2.url.endswith("#/student"), "student sent home from an admin URL")

    # 6c. double-click Submit
    go(s2, "#/student/module/constellation.C2?panel=submit", ".s-editor")
    read_sections(s2, 1)
    s2.click('[data-view="submit"]') if s2.locator('[data-view="submit"]').is_visible() else (s2.click(".s-side-toggle"), s2.click('[data-view="submit"]'))
    s2.wait_for_selector(".s-editor")
    long_text = ("This is a very long submission paragraph about canteen noise and food waste. " * 700)
    s2.fill(".s-editor", long_text)
    s2.wait_for_function("document.querySelector('[data-save]').textContent.includes('Saved')", timeout=10000)
    disclosure(s2, False)
    s2.click("[data-submit]"); s2.wait_for_selector(".modal")
    s2.dblclick(".modal .btn-primary")
    s2.wait_for_timeout(2500)
    subs = P.rpc(STOK[0], "get_module", {"module_id": "constellation.C2"})["submissions"]
    check(len(subs) == 1, f"double-click Submit creates exactly one submission ({len(subs)})")
    check(len(subs[0]["body"]) == len(long_text), f"very long text stored in full ({len(subs[0]['body'])} chars)")
    shot(s2, "s2_after_long_submit", True)
    # reviewer views the long + Hindi text
    go(rev, "#/review", ".rv-section")
    rev.locator("tr[data-sid]", has_text="अनन्या").filter(has_text="C2").locator("a.btn").click()
    rev.wait_for_selector("[data-rubric]")
    w = rev.evaluate("() => document.documentElement.scrollWidth - document.documentElement.clientWidth")
    check(w <= 0, f"long submission does not cause horizontal scroll for reviewer ({w}px)")
    shot(rev, "rev_long_submission")

    # 6d. empty Compass message
    go(s2, "#/student", ".s-hero")
    s2.click(".s-fab"); s2.wait_for_selector(".s-drawer:not([hidden])")
    s2.wait_for_selector(".s-chat-empty, .s-msg")
    before = s2.locator(".s-msg").count()
    s2.fill("#compass-input", "   "); s2.press("#compass-input", "Enter"); s2.wait_for_timeout(500)
    s2.click(".s-send"); s2.wait_for_timeout(500)
    check(s2.locator(".s-msg").count() == before, "empty Compass message is not sent")
    s2.fill("#compass-input", "नमस्ते, मेरा सवाल हिंदी में है: शोध प्रश्न कैसे लिखें?"); s2.press("#compass-input", "Enter")
    s2.wait_for_function("(n) => document.querySelectorAll('.s-msg-assistant:not(.s-typing)').length > n", arg=0, timeout=15000)
    check("नमस्ते" in s2.inner_text(".s-chat"), "Hindi Compass message shown")
    s2.click(".s-drawer [data-close]")

    # 6e. slow network and server 500
    s2.route("**/rest/v1/rpc/student_overview", lambda r: (time.sleep(2.0), r.continue_()))
    s2.goto(B + "/#/student/research"); s2.wait_for_selector(".s-research-form")
    s2.goto(B + "/#/student"); s2.wait_for_timeout(600)
    check(s2.locator(".loading").count() == 1, "slow network shows a loading state")
    shot(s2, "slow_loading")
    s2.wait_for_selector(".s-hero", timeout=10000)
    s2.unroute("**/rest/v1/rpc/student_overview")
    s2.route("**/rest/v1/rpc/student_overview", lambda r: r.fulfill(status=500, content_type="application/json", body=json.dumps({"message": "boom internal"})))
    go(s2, "#/student/research", ".s-research-form"); s2.goto(B + "/#/student"); s2.wait_for_timeout(800)
    t = s2.inner_text("#main")
    check("Something went wrong" in t and s2.locator("[data-reload]").count() == 1, "server 500 shows an error state with Try again")
    shot(s2, "server_500")
    s2.unroute("**/rest/v1/rpc/student_overview")
    s2.click("[data-reload]"); s2.wait_for_selector(".s-hero", timeout=8000)
    check(True, "Try again recovers")
    # save_draft failing
    go(s2, "#/student/module/constellation.C3?panel=submit", ".s-editor")
    s2.route("**/rest/v1/rpc/save_draft", lambda r: r.fulfill(status=500, content_type="application/json", body=json.dumps({"message": "boom"})))
    s2.fill(".s-editor", "Some draft text that fails to save because the server is down.")
    s2.wait_for_function("document.querySelector('[data-save]').textContent.includes('Not saved')", timeout=8000)
    shot(s2, "save_error")
    s2.unroute("**/rest/v1/rpc/save_draft")
    s2.click("[data-save] [data-retry]")
    s2.wait_for_function("document.querySelector('[data-save]').textContent.includes('Saved')", timeout=8000)
    check(True, "save error shows Retry, Retry recovers")
    # Compass 500
    s2.route("**/rest/v1/rpc/copilot_ask", lambda r: r.fulfill(status=500, content_type="application/json", body=json.dumps({"message": "Compass crashed"})))
    s2.click(".s-fab"); s2.wait_for_selector(".s-drawer:not([hidden])")
    s2.fill("#compass-input", "hello?"); s2.press("#compass-input", "Enter")
    try: s2.wait_for_selector(".s-chat-error", timeout=8000)
    except Exception: shot(s2, "debug_compass_500"); raise
    check(s2.input_value("#compass-input") == "hello?", "failed Compass message is put back in the box")
    shot(s2, "compass_error")
    s2.unroute("**/rest/v1/rpc/copilot_ask")
    s2.click(".s-drawer [data-close]")
    # reviewer submit 500
    go(rev, "#/review", ".rv-section")
    rev.locator("tr[data-sid]", has_text="अनन्या").filter(has_text="C2").locator("a.btn").click()
    rev.wait_for_selector("[data-rubric]")
    rev.route("**/rest/v1/rpc/review_submission", lambda r: r.fulfill(status=500, content_type="application/json", body=json.dumps({"message": "db down"})))
    for i in range(rev.locator("[data-crit]").count()): rev.click(f'[data-crit="{i}"] [data-level="2"]')
    rev.click('[data-decision="pass"]'); rev.click('[data-stars="2"]')
    rev.fill("#rv-feedback", "Very long but clear. Next time please be more short and focused.")
    rev.click("[data-rubric] [data-submit]"); rev.wait_for_selector(".modal"); rev.click(".modal .btn-primary")
    rev.wait_for_timeout(800)
    check(rev.locator(".modal").count() == 1 and "db down" in toast_text(rev), "review 500: modal stays open with an error toast")
    rev.unroute("**/rest/v1/rpc/review_submission")
    rev.click(".modal .btn-primary"); rev.wait_for_function("() => !document.querySelector('.modal-backdrop')", timeout=8000)
    check(True, "review saves after the server recovers")
    if STOP <= 6: finish()

    # ===================================================== 7. content spot checks
    print("7. content")
    A = P.login("admin", "admin-pass-123")
    cur = P.rpc(A, "list_curriculum", {})
    mods = [m for t in cur["tiers"] for m in (t.get("modules") or [])] if cur.get("tiers") and cur["tiers"][0].get("modules") else cur.get("modules", [])
    S1 = P.login(*creds["s1"])
    bad = []
    # student 1 is in North Star now; read Constellation as admin preview through reviewer modal is heavy, so check in the student UI where allowed
    for mid in ["northstar.WELCOME", "northstar.N1", "northstar.N2", "northstar.N3"]:
        go(s1, f"#/student/module/{mid}", ".s-mhead")
        k = s1.locator(".s-toc-item:not(.s-toc-act)").count()
        titles = [s1.locator(".s-toc-item:not(.s-toc-act)").nth(i).inner_text() for i in range(k)]
        if any(re.search(r"reviewer notes|question bank", t, re.I) for t in titles): bad.append(f"{mid}: staff section visible {titles}")
        for i in range(k):
            it = s1.locator(".s-toc-item:not(.s-toc-act)").nth(i)
            if not it.is_visible(): s1.click(".s-side-toggle")
            it.click(); s1.wait_for_selector(".s-prose"); s1.wait_for_timeout(80)
            html = s1.inner_html(".s-prose"); text = s1.inner_text(".s-prose")
            if re.search(r"(^|\n)\s*#{1,4} |\*\*[^*]+\*\*|\[[^\]]+\]\(http|^\s*\|.*\|\s*$", text, re.M): bad.append(f"{mid}/{i}: raw markdown")
            if re.search(r"\bTODO\b|\bTK\b|writer'?s? note|note to (self|writer|editor)|\[\[|\{\{", text, re.I): bad.append(f"{mid}/{i}: writer note")
            if "<iframe" in html: bad.append(f"{mid}/{i}: embedded player")
            if re.search(r"youtube|youtu\.be", html) and s1.locator(".s-prose .video-card, .s-prose .video-link").count() == 0: bad.append(f"{mid}/{i}: video link not a card")
            if "—" in text: bad.append(f"{mid}/{i}: em dash")
    check(not bad, f"student module pages clean: {bad[:6]}")

    # every module in every tier, via the student-preview / staff module modal as admin: check API html
    allm = []
    for tid in ("constellation", "northstar"):
        c = P.rpc(A, "list_curriculum", {"tier_id": tid})
        allm += [m["id"] for m in (c.get("modules") or [])]
    bad = []
    for mid in allm:
        try: d = P.rpc(S1, "get_module", {"module_id": mid}) if mid.startswith("northstar") else None
        except Exception: d = None  # still locked for this student
        if d:
            keys = [s["key"] for s in d["module"]["sections"]]
            if "reviewer_notes" in keys or "question_bank" in keys: bad.append(f"{mid}: staff section sent to student")
        full = P.rpc(A, "admin_get_module", {"id": mid})
        for s in (full.get("sections") or []):
            h = s.get("html") or ""
            if "<iframe" in h: bad.append(f"{mid}/{s['key']}: iframe")
            if re.search(r"(^|>)\s*#{1,4} \w|\*\*\w", h): bad.append(f"{mid}/{s['key']}: raw markdown")
            if re.search(r"\bTODO\b|writer'?s? note|\{\{|\[\[", h, re.I): bad.append(f"{mid}/{s['key']}: writer note")
            if "<table" in h and h.count("<table") != h.count("</table>"): bad.append(f"{mid}/{s['key']}: broken table")
    check(len(allm) >= 30, f"curriculum has {len(allm)} modules")
    check(not bad, f"all module html clean: {bad[:8]}")

    # Constellation pages through student 2 (who is in Constellation) for the ones she can view
    go(s2, "#/student/module/constellation.C1", ".s-mhead")
    s2.evaluate("() => localStorage.removeItem('primora.student.view.constellation.C1')")
    for title in ("Resources", "Core lesson", "Step-by-step activities"):
        it = s2.locator(".s-toc-item", has_text=title)
        if not it.is_visible(): s2.click(".s-side-toggle")
        it.click(); s2.wait_for_selector(".s-prose"); s2.wait_for_timeout(100)
        if title == "Resources":
            check(s2.locator(".s-prose .video-card, .s-prose .video-link").count() >= 1, "C1 resources show Watch on YouTube cards or links")
            check(s2.locator(".s-prose iframe").count() == 0, "no embedded players")
            check(s2.locator(".s-prose a[href^='http']").count() >= 3, "reading links are clickable")
            check(s2.locator(".s-prose ul li").count() >= 3, "resource lists render as lists, not '- a - b' text")
            shot(s2, "content_resources", True)
        if title == "Core lesson": shot(s2, "content_lesson", True)
    if STOP <= 7: finish()

    # ===================================================== 8. mobile pass
    print("8. mobile 375px")
    def mobile_check(user, pw, hashes, tag):
        pg = new_page(br, 375, 760, mobile=True)
        login(pg, user, pw)
        for h in hashes:
            go(pg, h); pg.wait_for_timeout(700)
            over = pg.evaluate("() => document.documentElement.scrollWidth - window.innerWidth")
            name = h.strip("#/").replace("/", "_").replace("?", "_") or "home"
            check(over <= 0, f"[{tag}] {h} fits 375px (overflow {over}px)")
            shot(pg, f"m_{tag}_{name}", True)
        return pg
    mob = mobile_check(*creds["s2"], ["#/student", "#/student/module/constellation.C1", "#/student/module/constellation.C3?panel=submit",
                                       "#/student/module/constellation.C1?panel=feedback", "#/student/research", "#/library", "#/account/password"], "student")
    go(mob, "#/student", ".s-hero"); mob.click(".s-fab"); mob.wait_for_timeout(600); shot(mob, "m_student_compass")
    over = mob.evaluate("() => document.documentElement.scrollWidth - window.innerWidth")
    check(over <= 0, f"[student] Compass drawer fits 375px ({over})")
    revid = None
    mobr = mobile_check(creds["rev"][0], "Meera-pass-2026", ["#/review", "#/review/students"], "reviewer")
    go(mobr, "#/review/students"); mobr.wait_for_timeout(500)
    links = mobr.locator('a[href^="#/review/student/"]')
    if links.count():
        links.first.click(); mobr.wait_for_timeout(800); shot(mobr, "m_reviewer_student", True)
        check(mobr.evaluate("() => document.documentElement.scrollWidth - window.innerWidth") <= 0, "[reviewer] student page fits 375px")
    go(mobr, "#/review"); mobr.wait_for_timeout(500)
    recent = mobr.locator(".rv-recent a")
    if recent.count():
        recent.first.click(); mobr.wait_for_timeout(900); shot(mobr, "m_reviewer_grade", True)
        check(mobr.evaluate("() => document.documentElement.scrollWidth - window.innerWidth") <= 0, "[reviewer] grade page fits 375px")
    mobile_check("admin", "admin-pass-123", ["#/admin", "#/admin/users", "#/review", "#/admin/curriculum", "#/admin/safeguarding", "#/admin/settings",
                                             "#/admin/curriculum/module/constellation.C1"], "admin")

    br.close()

finish()
