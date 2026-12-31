"""Optional headless playback test. Run after building the demo and frontend."""

import subprocess
import sys
import time
from pathlib import Path

from playwright.sync_api import sync_playwright

root = Path(__file__).resolve().parent
(root / "cache").mkdir(exist_ok=True)
proc = subprocess.Popen(
    [sys.executable, "-m", "uvicorn", "main:app", "--port", "8017"], cwd=root
)
try:
    with sync_playwright() as p:
        browser = p.chromium.launch(
            channel="msedge", args=["--enable-unsafe-swiftshader"]
        )
        page = browser.new_page(viewport={"width": 1366, "height": 768})
        errors = []
        page.on("pageerror", lambda e: errors.append(str(e)))
        page.on("console", lambda m: print(m.text[:200]) if m.type == "error" else None)
        page.set_default_timeout(15000)
        time.sleep(1)
        assert proc.poll() is None
        page.goto("http://127.0.0.1:8017")
        page.get_by_text("LapRewind Circuit", exact=False).first.click()
        page.get_by_text("LEADER").first.wait_for()
        page.locator(".play").click()
        page.wait_for_function("Number(document.querySelector('input').value)>0.2")
        page.locator(".play").click()
        page.get_by_role("button", name="SOL PIT IN").click()
        page.wait_for_selector("button.line:has-text('PIT')")
        page.get_by_text("ORBIT", exact=False).click()
        page.wait_for_timeout(700)
        page.screenshot(path=str(root / "cache" / "preview.png"))
        assert not errors, errors
        print("Browser playback and seek passed")
        browser.close()
finally:
    proc.terminate()
    proc.wait()
