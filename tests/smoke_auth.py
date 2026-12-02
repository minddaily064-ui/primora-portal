import json, urllib.request, sys
from playwright.sync_api import sync_playwright
B = "http://localhost:8787"
errors = []
with sync_playwright() as p:
    b = p.chromium.launch(); pg = b.new_page(viewport={"width": 1280, "height": 800})
    pg.on("console", lambda m: errors.append(m.text) if m.type == "error" else None)
    pg.on("pageerror", lambda e: errors.append(str(e)))
    pg.goto(B); pg.wait_for_selector("#login")
    pg.screenshot(path="tests/shot_login.png")
    pg.fill("#username", "admin"); pg.fill("#password", "wrong"); pg.click("button[type=submit]")
    pg.wait_for_selector(".form-error:not([hidden])"); print("bad login msg:", pg.inner_text(".form-error"))
    pg.fill("#password", "admin-pass-123"); pg.click("button[type=submit]")
    pg.wait_for_selector(".topbar"); print("after login hash:", pg.url.split("#")[1], "| nav:", pg.inner_text(".mainnav").replace("\n", " | "))
    pg.goto(B + "/#/library"); pg.wait_for_selector(".link-card"); print("library cards:", pg.locator(".link-card").count())
    pg.click("text=Resource library"); pg.wait_for_selector(".video-card"); print("video cards:", pg.locator(".video-card").count())
    pg.screenshot(path="tests/shot_library.png", full_page=False)
    b.close()
print("console errors:", [e for e in errors if "fonts.g" not in e][:5])
