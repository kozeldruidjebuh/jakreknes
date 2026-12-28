"""Offline regression checks. All browser requests are intercepted."""
from pathlib import Path
from urllib.parse import urlsplit
import shutil

from playwright.sync_api import sync_playwright, expect

ROOT = Path(__file__).resolve().parents[1]
SITE = "https://calendar.invalid/"
DAY = "2030-01-15"
SLOT = dict(id="slot", starts_at=DAY+"T11:00:00Z", ends_at=DAY+"T13:00:00Z",
            booked=False, allowed_activities=["Film"])
EVENT = dict(id="event", list_id="list", title="Výstava současného umění v zámecké zahradě " + "Žluťoučký" * 8, state="scheduled",
             starts_at=DAY+"T15:00:00Z", ends_at=DAY+"T16:00:00Z", place="Galerie")
PLANS = dict(lists=[dict(id="list", name="Kultura")], items=[EVENT], news=[])


def scenario(browser, role, width, modern=False):
    page = browser.new_page(viewport={"width": width, "height": 850}, service_workers="block")
    page.set_default_timeout(10000)
    page.clock.set_fixed_time("2030-01-15T08:00:00Z")
    errors, calls = [], []
    page.on("pageerror", lambda error: errors.append(str(error)))
    page.on("dialog", lambda dialog: dialog.accept())
    page.add_init_script("""window.violations = [];
        document.addEventListener('securitypolicyviolation', e => violations.push(e.violatedDirective))""")
    replies = {"jr_my_role": role, "jr_calendar_v2": [SLOT], "jr_slot_ideas": [],
               "jr_plans": PLANS, "logout": {}, "jr_add_slot": "added", "jr_book_slot": "slot"}

    rights = dict(flags=[False, True, True, False], version=0, pending=None, mine=None)

    def intercept(route):
        req = route.request
        if req.url.startswith(SITE):
            path = urlsplit(req.url).path[1:] or "index.html"
            if path == "index.html" or (ROOT / "src" / Path(path).name == ROOT / path):
                return route.fulfill(path=ROOT / path)
        name = urlsplit(req.url).path.split("/")[-1]
        if name in ("jr_notifications","jr_theme"):
            return route.fulfill(status=404, json={"code": "PGRST202"})
        if req.method != "POST" or name not in {*replies, "calendar-login", "jr_permissions", "jr_calendar_v3"}:
            errors.append(name)
            return route.abort()
        data = req.post_data_json
        calls.append((name, data))
        if name == "calendar-login":
            result = dict(access_token="fake", expires_in=600) if "code" in data else {}
        else:
            if req.headers.get("authorization") != "Bearer fake":
                errors.append("missing test session")
            if name == "jr_calendar_v3":
                if not modern:
                    return route.fulfill(status=404, json={"code": "PGRST202"})
                result = dict(rights=rights, slots=[dict(SLOT, own=role == "gabriela")])
            elif name == "jr_permissions":
                if data["p_action"] == "propose":
                    rights.update(version=1, pending=data["p_flags"], mine=True)
                if data["p_action"] == "accept":
                    rights.update(version=2, flags=rights["pending"], pending=None, mine=None)
                result = rights
            else:
                result = replies[name]
        if name in ("jr_add_slot", "jr_book_slot"):
            replies["jr_calendar_v2"] = None
        return route.fulfill(status=503 if result is None else 200, json=result if result is not None else {})

    page.route("**/*", intercept)
    page.goto(SITE)
    loc = page.locator
    expect(loc("#person")).to_be_visible()
    loc("#person").focus()
    page.keyboard.press("Tab")
    expect(loc("#submit")).to_be_focused()
    assert loc("#submit").evaluate(
        "el => el.matches(':focus-visible') && getComputedStyle(el).outlineStyle !== 'none'"
    )
    page.fill("#person", role)
    page.click("#submit")
    page.fill("#pin", "12345678")
    page.click("#submit")
    expect(loc("#logout")).to_contain_text(role.title())
    expect(loc("#detail article")).to_have_count(2)
    assert loc("#detail article").filter(has_text="Výstava").count() == 1
    expect(loc("#timeline button").filter(has_text="Výstava")).to_have_count(1)
    expect(loc("#accessUntil")).to_contain_text("Dočasné přihlášení do")
    assert page.evaluate("!localStorage.getItem('jr.device.v1')")
    assert page.evaluate("getComputedStyle(document.querySelector('#grid')).display") == "grid"
    page.evaluate("document.fonts.ready")
    original_theme = loc("body").get_attribute("data-theme")
    palettes = set()
    for theme in ("light", "nature", "dark"):
        palettes.add(page.evaluate("""theme => {
            document.body.dataset.theme = theme
            return getComputedStyle(document.body).backgroundColor
        }""", theme))
        assert page.evaluate("document.documentElement.scrollWidth <= innerWidth")
        assert loc("#detail article").evaluate_all(
            "rows => rows.every(el => el.scrollWidth <= el.clientWidth + 1)"
        )
        if width <= 760:
            tabs = loc("#tabs > button:visible")
            expect(tabs).to_have_count(5)
            assert tabs.evaluate_all("""buttons => buttons.every(el =>
                el.clientHeight >= 44 && el.scrollWidth <= el.clientWidth + 1
            )""")
    assert len(palettes) == 3
    page.evaluate("""theme => {
        if (theme === null) delete document.body.dataset.theme
        else document.body.dataset.theme = theme
    }""", original_theme)
    if modern:
        page.click("#settings")
        page.click("#permissions")
        page.select_option("#rights select", index=1)
        page.click("[data-op=propose]")
        expect(loc("[data-op=withdraw]")).to_be_visible()
        expect(loc("[data-op=accept]")).to_have_count(0)
        assert ("jr_permissions", {"p_action": "propose", "p_version": 0,
                                    "p_flags": [True]*4}) in calls
        assert page.evaluate("rightsContent.scrollWidth <= rightsContent.clientWidth")
        page.click("#closeRights")
        expect(loc("#permissions")).to_contain_text("návrh")
        expect(loc("#add")).to_have_count(int(role == "gabriela"))
        # Simulate receiving a proposal from the other member.
        rights["mine"] = False
        page.click("#settings")
        page.click("#permissions")
        page.click("[data-op=accept]")
        expect(loc("#rightsMessage")).to_have_text("Změna platí.")
        page.click("#closeRights")
        expect(loc("#add")).to_be_visible()
        expect(loc("[data-id=slot]")).to_have_text("Odebrat" if role == "gabriela" else "Vybrat")
        assert ("jr_permissions", {"p_action": "accept", "p_version": 1}) in calls
        assert not errors and not page.evaluate("violations"), errors
        page.close()
        print(role, width, "permissions OK")
        return
    expect(loc("#permissions")).to_be_hidden()
    assert ("jr_calendar_v2", {"p_from": "2029-12-31T23:00:00.000Z",
                               "p_to": "2030-01-31T23:00:00.000Z"}) in calls

    page.click("#showPlans")
    expect(loc("#board")).to_be_visible()
    page.fill("#findIdea", "vystava")
    expect(loc("#ideas article")).to_be_visible()
    page.fill("#findIdea", "zzz")
    expect(loc("#noMatch")).to_be_visible()
    page.click('#ideas [data-act=new]')
    page.fill('#ideaForm [name=title]', "Test")
    page.click("#ideaForm .primary")
    expect(loc("#notice")).to_have_text("Uloženo.")
    assert any(n == "jr_plans" and q["action"] == "new" and q["data"]["title"] == "Test"
               for n, q in calls)
    assert not page.evaluate("violations")
    page.reload()
    expect(loc("#findIdea")).to_be_visible()
    assert sum(n == "calendar-login" for n, _ in calls) == 2
    assert page.evaluate("document.documentElement.scrollWidth <= innerWidth")

    replies["jr_slot_ideas"] = None
    replies["jr_plans"] = dict(lists=[], items=[], news=[])
    page.click("#refresh")
    expect(loc("#ideas")).to_contain_text("Začněte prvním seznamem")
    page.click("#showCal")
    expect(loc("#detail article")).to_have_count(1)
    if role == "gabriela":
        page.click('#add label:has([value="Film"])')
        page.click("#overnight")
        page.select_option('#add [name=Do]', "00:15")
        page.click("#add .primary")
        action = "jr_add_slot"
    else:
        expect(loc("#add")).to_have_count(0)
        page.click("[data-id=slot]")
        page.click('#book label:has([name=activity])')
        page.locator('#book label:has([name=place])').first.click()
        page.click("#book .primary")
        action = "jr_book_slot"
    expect(loc("#notice")).to_have_text("Uloženo. Obnov kalendář.")
    writes = [q for n, q in calls if n == action]
    assert len(writes) == 1
    if role == "gabriela":
        assert writes[0]["p_end"] == DAY+"T23:15:00.000Z"
    else:
        assert writes[0]["p_slot_id"] == "slot"
    page.click("#settings")
    page.click("#logout")
    expect(loc("#login")).to_be_visible()
    assert page.evaluate("sessionStorage.getItem('jr.tab.v1')") is None
    page.evaluate("""sessionStorage.setItem('jr.tab.v1', JSON.stringify({token:'fake', deadline:1}))""")
    assert not page.evaluate("violations")
    page.reload()
    expect(loc("#login")).to_be_visible()
    assert page.evaluate("sessionStorage.getItem('jr.tab.v1')") is None
    assert not page.evaluate("violations")
    assert not errors, errors
    page.close()
    print(role, width, "OK")


if __name__ == "__main__":
    with sync_playwright() as pw:
        browser = pw.chromium.launch(executable_path=shutil.which("chromium"))
        for user in ("daniel", "gabriela"):
            for size in (390, 1366):
                scenario(browser, user, size)
                scenario(browser, user, size, modern=True)
        browser.close()
