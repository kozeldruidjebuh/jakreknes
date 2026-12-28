"""Synthetic data only. Browser traffic stays inside Playwright."""
from regression import SITE, ROOT, EVENT, PLANS, SLOT, shutil, sync_playwright, expect, urlsplit
from uuid import UUID
import os

def scenario(browser, width, role):
    p = browser.new_page(viewport={"width":width,"height":800}, service_workers="block")
    p.set_default_timeout(8000)
    p.clock.set_fixed_time("2030-01-15T08:00:00Z")
    errors = []
    p.on("pageerror", lambda e: errors.append(str(e)))
    rows = [dict(id=str(UUID(int=i)), kind=k, object_id=str(UUID(int=10+i)),
                 revision=1, created_at=f"2030-01-{16-i}T07:30:00Z", read_at=None if i<4 or i==5 else "2030-01-15T07:50:00Z",
                 reaction="pending" if i in (1,3,5) else "none", resolved_at=None)
            for i,k in enumerate(["plan.propose","booking.confirm","rights.propose","plan.update","series_collision.pending"],1)]
    rights = dict(flags=[False,True,True,False],version=1,pending=[True]*4,mine=False)
    prefs = dict(discreet=False,categories=["proposals","bookings","rights"],revision=0)
    booking = dict(SLOT,id=rows[1]["object_id"], booked=True, activities=["Film"],location="Doma",
                   starts_at="2030-02-11T09:00:00Z",ends_at="2030-02-11T11:00:00Z")
    removed = dict(id="00000000-0000-0000-0000-000000000099",rev=3,state="cancelled",
                   mine=False,ack=False,restore="none",allowed=["Film"],
                   body=dict(start=booking["starts_at"],end=booking["ends_at"],activities=["Film"],place="Park",ideas=[]))
    def route(r):
        path = urlsplit(r.request.url).path[1:]
        if r.request.url.startswith(SITE):
            return r.fulfill(path=ROOT/(path or "index.html"))
        name = path.split("/")[-1]
        data = r.request.post_data_json
        action = data.get("p_action")
        if name=="jr_theme": return r.fulfill(json="light")
        if name=="calendar-login":
            out = dict(access_token="fake",expires_in=900) if "code" in data else {}
        elif name=="jr_my_role": out = role
        elif name=="jr_calendar_v3": out=dict(rights=rights,slots=[booking],bookings=[removed])
        elif name=="jr_slot_ideas": out=[]
        elif name=="jr_plans":
            assert data["action"]=="read"
            out=dict(PLANS,items=[dict(EVENT,id=rows[0]["object_id"])])
        elif name=="jr_permissions":
            assert action=="read"
            out=rights
        elif name=="jr_mail_settings" and width==320:
            return r.fulfill(status=404,json={"code":"PGRST202"})
        elif name in ("jr_mail_choices","jr_mail_settings"):
            if data:
                assert data["p_revision"]==prefs["revision"]
                prefs.update(discreet=data.get("p_discreet",False),categories=data["p_categories"],revision=prefs["revision"]+1)
            out=prefs
        elif name in ("jr_inbox","jr_notifications"):
            assert action in ("count","seen","seen_all","page","booking")
            subset=[i for i in rows if i["id"]==data.get("p_id")] if action=="seen" else rows
            if action in ("seen","seen_all"):
                for item in subset: item["read_at"]="2030-01-15T08:00:00Z"
            out=dict(unread=sum(not i["read_at"] for i in rows),items=subset,more=False)
            if action=="booking":out=dict(starts_at=booking["starts_at"])
        elif name=="logout": out={}
        else:
            errors.append(name)
            return r.abort()
        return r.fulfill(json=out)
    p.route("**/*",route)
    p.goto(SITE)
    p.fill("#person",role)
    p.click("#submit")
    p.fill("#pin","12345678")
    p.click("#submit")
    expect(p.locator("#badge")).to_have_text("4")
    p.click("#bell")
    expect(p.locator(".alertRow")).to_have_count(5)
    def check_layout():
        assert p.evaluate("document.documentElement.scrollWidth <= innerWidth && alerts.scrollWidth <= alerts.clientWidth")
    def shot(name):
        if width==390 and os.getenv("SHOTS"):
            p.mouse.move(1,1)
            p.screenshot(path=os.path.join(os.environ["SHOTS"], name+".png"))
    check_layout()
    shot("oznameni")
    p.locator(".alertRow").last.click()
    expect(p.locator("#alerts h3")).to_contain_text("Změna výskytů série")
    expect(p.get_by_role("button", name="Zobrazit změny série")).to_be_visible()
    assert rows[-1]["reaction"]=="pending"
    p.click("text=Všechna oznámení")
    p.click("text=Označit vše jako přečtené")
    expect(p.locator("#alertStatus")).to_contain_text("Přečteno")
    expect(p.locator("#badge")).to_be_hidden()
    assert rows[0]["reaction"]=="pending"
    p.click("text=E-maily")
    expect(p.locator("#alerts label")).to_have_count(4 if width==320 else 5)
    check_layout()
    if width!=320:
        p.check("#discreet")
    shot("volby")
    p.click("text=Změny plánů")
    p.click("text=Uložit výběr")
    expect(p.locator("#alertStatus")).to_contain_text("uložen")
    assert "updates" in prefs["categories"] and len(prefs["categories"])==4
    assert prefs["discreet"]==(width!=320)
    p.click("text=Všechna oznámení")
    p.locator(".alertRow").first.click()
    p.click("text=Otevřít plán")
    expect(p.locator("#ideas article details[open]")).to_be_visible()
    p.click("#bell")
    p.locator(".alertRow").nth(1).click()
    p.click("text=Zobrazit rezervaci")
    expect(p.locator("#detail article")).to_be_focused()
    expect(p.locator("#month")).to_contain_text("Únor")
    with p.expect_download() as download:
        p.click("article [data-export]")
    assert rows[1]["object_id"]+"@jakreknes.cz" in download.value.path().read_text()
    with p.expect_download() as download:
        p.click(".cancel-history [data-export]")
    cancel = download.value.path().read_text()
    assert removed["id"]+"@jakreknes.cz" in cancel and "STATUS:CANCELLED" in cancel and "SEQUENCE:3" in cancel
    p.click("#bell")
    p.locator(".alertRow").nth(2).click()
    p.click("text=Otevřít oprávnění")
    expect(p.locator("[data-op=accept]")).to_be_visible()
    p.click("#closeRights")
    p.click("#settings")
    p.click("#logout")
    expect(p.locator("#bell")).to_be_hidden()
    assert not p.locator("#alertBody").inner_text()
    assert not errors,errors
    p.close()
    print(width,role,"PASS")

if __name__=="__main__":
    with sync_playwright() as pw:
        browser=pw.chromium.launch(executable_path=shutil.which("chromium"))
        for size,user in [(390,"daniel"),(320,"gabriela"),(1366,"gabriela")]:
            scenario(browser,size,user)
        browser.close()
