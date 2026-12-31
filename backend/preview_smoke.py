"""Optional Edge regression test against the running Stage 2 preview."""

import sys
from playwright.sync_api import sync_playwright

with sync_playwright() as p:
    browser = p.chromium.launch(
        channel="msedge", args=["--enable-unsafe-swiftshader", "--mute-audio"]
    )
    page = browser.new_page(viewport={"width": 1440, "height": 900})
    errors = []
    page.on("pageerror", lambda e: errors.append(str(e)))
    page.set_default_timeout(20000)
    # Tap the actual output graph in the muted test browser, before the speakers.
    page.add_init_script("""
      const original = AudioNode.prototype.connect;
      AudioNode.prototype.connect = function(dest, ...args) {
        if(dest instanceof AudioDestinationNode){
          const meter = this.context.createAnalyser();
          original.call(this,meter);
          window.level = () => {
            const v=new Float32Array(meter.fftSize);
            meter.getFloatTimeDomainData(v);
            return Math.max(...v.map(Math.abs));
          }
        }
        return original.call(this,dest,...args)
      }
    """)
    page.goto("http://127.0.0.1:8018")
    page.get_by_label("Season").select_option("2025")
    page.get_by_label("Search rounds").fill("Melbourne")
    page.locator(".rounds button").filter(has_text="Replay").wait_for()
    page.get_by_label("Search rounds").fill("")
    page.get_by_label("Season").select_option("2026")
    page.locator(".rounds button").first.wait_for()
    page.screenshot(path="cache/launcher.png")
    if "--import" in sys.argv:
        page.locator(".rounds button").first.click()
        page.get_by_role("button", name="Cancel").click()
        page.get_by_text("Cancelled.", exact=False).wait_for(timeout=90000)
        page.locator(".rounds button").first.click()
        page.get_by_role("button", name="Cancel").wait_for()
        print("Cancelled and resumed 2026 round 1")
    else:
        page.get_by_role("button", name="Saved replays", exact=False).first.click()
        page.locator(".library button").filter(has_text="2025 Australian").click()
        page.get_by_text("DNS", exact=True).wait_for()
        page.get_by_text("AUDIO", exact=False).first.click()
        assert not page.get_by_label("Engine sound").is_checked()
        for name in ("Wind", "Crowd", "Nearby"):
            page.get_by_label(name, exact=True).fill("0")
        page.get_by_label("Engine sound").check()
        page.get_by_text("ENGINE ON", exact=True).wait_for()
        page.get_by_role("button", name="Done").click()
        page.locator(".play").click()
        page.locator(".caption").wait_for()
        page.wait_for_function(
            "Number(document.querySelector('.timeline input').value)>0.5"
        )
        page.wait_for_function("window.level && window.level() > .001")
        print("Audio peak", page.evaluate("window.level()"))
        page.locator(".play").click()
        page.wait_for_function("window.level() < .0001")
        page.get_by_label("Toggle engine").click()
        page.get_by_text("ENGINE OFF", exact=True).wait_for()
        page.get_by_label("Toggle engine").click()
        page.get_by_text("ENGINE ON", exact=True).wait_for()
        page.locator("aside button").filter(has_text="VER").first.click()
        page.locator("section strong").filter(has_text="VER").wait_for()
        page.screenshot(path="cache/audio-preview.png")
        print(
            "2025 roster, playback, captions, driver selection and engine toggle passed"
        )
    assert not errors, errors
    browser.close()

