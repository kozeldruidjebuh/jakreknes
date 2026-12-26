"""Offline checks for ambiguous responses and paginated reads."""
from regression import SITE, ROOT, PLANS, shutil, sync_playwright, expect, urlsplit
from uuid import UUID


def scenario(browser):
    page = browser.new_page(viewport={"width": 320, "height": 700}, service_workers="block")
    page.set_default_timeout(6000)
    errors, writes, reads = [], [], []
    page.on("pageerror", lambda e: errors.append(str(e)))
    page.on("dialog", lambda dialog: dialog.accept())
    category = dict(id=str(UUID(int=1)), name="Výlet", rev=1, active=True)
    version = dict(name="Výlet", version=1, description="Najít cestu", conditions="")
    task = dict(id=str(UUID(int=2)), rev=1, issuer="alex", assignee="sam", mine=True,
                state="offered", actions=["cancel"], current=version, versions=[version],
                history=[dict(action="offer", version=1, actor="alex", at=0)])

    def route(r):
        path = urlsplit(r.request.url).path[1:]
        if r.request.url.startswith(SITE):
            return r.fulfill(path=ROOT / (path or "index.html"))
        name = path.split("/")[-1]
        replies = {"calendar-login": dict(access_token="fake", expires_in=900),
                   "jr_my_role": "daniel", "jr_theme": "dark", "logout": {},
                   "jr_slot_ideas": [], "jr_plans": PLANS,
                   "jr_notifications": dict(unread=0), "jr_calendar_v3": dict(slots=[])}
        if name in replies:
            return r.fulfill(json=replies[name])
        if name == "jr_rewards":
            return r.fulfill(json=dict(items=[], more=False))
        if name != "jr_tasks":
            errors.append(name)
            return r.abort()
        data = r.request.post_data_json
        action = data["p_action"]
        if action == "categories":
            return r.fulfill(json=dict(items=[category]))
        if action == "list":
            offset = data["p_data"]["offset"]
            reads.append(offset)
            return r.fulfill(json=dict(items=[task] * (1 if offset else 30), more=not offset))
        if action == "offer":
            writes.append(data)
            if len(writes) == 1:
                return r.abort()
            return r.fulfill(json=dict(id=task["id"]))
        if action == "get":
            return r.fulfill(json=task)
        errors.append(action)
        return r.abort()

    page.route("**/*", route)
    page.goto(SITE)
    page.fill("#person", "daniel")
    page.click("#submit")
    page.fill("#pin", "12345678")
    page.click("#submit")
    page.click("#showTasks")
    page.click("[data-action=next]")
    expect(page.locator(".tb-card")).to_have_count(1)
    page.click("[data-action=prev]")
    page.click("[data-action=new]")
    assert reads == [0, 30, 0]
    page.fill("#taskBoard textarea[name=description]", version["description"])
    page.click("#taskBoard form .primary")
    page.click("#taskBoard [data-action=retry]")
    expect(page.locator(".tb-columns")).to_be_visible()
    assert len(writes) == 2 and writes[0] == writes[1]
    page.click("#showCal")
    expect(page.locator("#taskBoard")).to_be_empty()
    expect(page.locator("#tabs")).not_to_have_attribute("inert", "")
    assert not errors, errors
    page.close()


with sync_playwright() as pw:
    browser = pw.chromium.launch(executable_path=shutil.which("chromium"))
    scenario(browser)
    browser.close()
    print("PASS task pagination, retry and cleanup")
