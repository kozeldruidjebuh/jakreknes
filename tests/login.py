"""Simulated login, no requests leave the browser context."""
from playwright.sync_api import sync_playwright, expect
from regression import ROOT, SITE
import shutil
from urllib.parse import urlsplit


def scenario(browser):
    context = browser.new_context(viewport={"width": 360, "height": 740}, service_workers="block")
    errors, calls = [], []
    mode = {"offline": False, "expired": False, "limited": False}
    context.on("weberror", lambda e: errors.append(str(e.error)))

    def route_request(route):
        req = route.request
        path = urlsplit(req.url).path
        if req.url.startswith(SITE):
            file = ROOT / (path.lstrip("/") or "index.html")
            if file == ROOT / "index.html" or file.parent == ROOT / "src":
                return route.fulfill(path=file)
        if req.method != "POST":
            return route.abort()
        name = path.split("/")[-1]
        calls.append(name)
        if name=="jr_theme": return route.fulfill(json="light")
        if mode["offline"]:
            return route.abort()
        if name == "calendar-login":
            if mode["limited"]:
                return route.fulfill(status=429, json={})
            if "code" not in req.post_data_json:
                return route.fulfill(json=dict(otp_seconds=300, resend_seconds=60, remember_available=True))
            assert req.post_data_json["remember"] is True
            return route.fulfill(json=dict(access_token="fake", expires_in=600, refresh_token="first"))
        if name == "token":
            assert req.post_data_json["refresh_token"] == "first"
            return route.fulfill(json=dict(access_token="renewed", refresh_token="second", expires_in=600))
        if name == "jr_session_window" and mode["expired"]:
            return route.fulfill(status=401, json={"code": "PT401"})
        replies = {"jr_notifications": {"unread": 0}, "jr_session_window": dict(server_now="2030-01-01T00:00:00Z",
                                              expires_at="2030-01-31T00:00:00Z"),
                   "jr_my_role": "daniel", "jr_calendar_v3": dict(
                       rights=dict(flags=[False, True, True, False]), slots=[]),
                   "jr_plans": dict(lists=[], news=[], items=[]), "jr_slot_ideas": [], "logout": {}}
        return route.fulfill(json=replies[name])

    context.route("**/*", route_request)
    page = context.new_page()
    page.clock.set_fixed_time("2030-01-01T00:00:00Z")
    page.goto(SITE)
    page.fill("#person", "Daniel")
    page.click("#submit")
    expect(page.locator("#validity")).to_contain_text("5:00")
    expect(page.locator("#resend")).to_contain_text("1:00")
    page.reload()
    expect(page.locator("#pin")).to_be_visible()
    page.clock.set_fixed_time("2030-01-01T00:01:02Z")
    mode["limited"] = True
    page.click("#resend")
    expect(page.locator("#error")).to_contain_text("Počkej")
    expect(page.locator("#resend")).to_have_text("Poslat nový kód")
    mode["limited"] = False
    page.check("#remember")
    page.evaluate("""() => {
        const clipboardData=new DataTransfer();
        clipboardData.setData('text/plain','1234 5678');
        document.querySelector('#pin').dispatchEvent(new ClipboardEvent('paste',{clipboardData}));
    }""")
    expect(page.locator("#pin")).to_have_value("12345678")
    page.click("#submit")
    page.click("#showPlans")
    page.wait_for_selector("#tabs:not([inert])")
    mode["offline"] = True
    page.reload()
    expect(page.locator("#reconnect")).to_be_visible()
    mode["offline"] = False
    page.evaluate("window.dispatchEvent(new Event('online'))")
    expect(page.locator("#board")).to_be_visible()
    assert calls.count("calendar-login") == 3
    assert "first" not in page.evaluate("JSON.stringify(sessionStorage)")

    # Two tabs return after the same expiry. Only the first one rotates.
    other = context.new_page()
    other.clock.set_fixed_time("2030-01-01T00:01:02Z")
    other.goto(SITE)
    expect(other.locator("#tabs")).to_be_visible()
    for tab in [page, other]:
        tab.clock.set_fixed_time("2030-01-01T00:15:00Z")
        tab.evaluate("document.dispatchEvent(new Event('visibilitychange'))")
    for tab in [page, other]:
        tab.wait_for_selector('body:not(.checking)', state='attached')
    assert calls.count("token") == 1
    assert page.evaluate("JSON.parse(localStorage['jr.device.v1']).refresh==='second'")
    page.click("#settings")
    page.click("#logout")
    expect(other.locator("#login")).to_be_visible()
    for tab in [page, other]:
        assert tab.evaluate("!localStorage['jr.device.v1'] && !sessionStorage['jr.tab.v1']")
    assert calls.count("logout") == 1
    # A server-side session rejection overrides a locally valid timestamp.
    mode["expired"] = True
    page.evaluate("""localStorage['jr.device.v1']=JSON.stringify({
      id:'test',token:'fake',refresh:'fake',deadline:Date.now()+9999999})""")
    page.reload()
    expect(page.locator("#login")).to_be_visible()
    assert not page.evaluate("localStorage['jr.device.v1']")
    assert calls.count("token") == 1
    assert not errors, errors
    context.close()
    print("OK countdown, paste, retry, offline, tabs, logout, server expiry")


if __name__ == "__main__":
    with sync_playwright() as pw:
        browser = pw.chromium.launch(executable_path=shutil.which("chromium"))
        scenario(browser)
        browser.close()
