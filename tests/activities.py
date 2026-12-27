"""Catalog workflows with synthetic sessions. No external traffic."""
from regression import ROOT, SITE, SLOT, shutil, sync_playwright, expect, urlsplit
from pathlib import Path
import os

def scenario(browser,width,role):
    page=browser.new_page(viewport=dict(width=width,height=840),service_workers="block")
    page.set_default_timeout(12000)
    page.clock.set_fixed_time("2030-01-15T08:00:00Z")
    page.on("dialog",lambda dialog:dialog.accept())
    errors, writes=[],[]
    page.on("pageerror",lambda e: errors.append(str(e)))
    catalog=dict(version=1,revision=0,defaults=["1"],items=[
        dict(id=str(i),label=name,active=i!=3,custom=i==4)
        for i,name in enumerate(["Procházka","Film","Divadlo","Koncert","Vlastní program"])])
    def route(r):
        path=urlsplit(r.request.url).path[1:]
        if r.request.url.startswith(SITE):
            return r.fulfill(path=ROOT/(path or "index.html"))
        name=path.split("/")[-1]
        data=r.request.post_data_json
        if name=="jr_activities":
            action=data["p_action"]
            if action=="defaults":
                assert data["p_revision"]==catalog["revision"]
                catalog.update(defaults=data["p_ids"],revision=catalog["revision"]+1)
            if action in ("edit","add"):
                assert data["p_version"]==catalog["version"]
                if action=="add":
                    catalog["items"].append(dict(id="5",label=data["p_label"],active=True,custom=False))
                else:
                    catalog["items"][int(data["p_id"])].update(label=data["p_label"],active=data["p_active"])
                catalog["version"]+=1
            return r.fulfill(json=catalog)
        if name in ("jr_catalog_slot","jr_book_slot"):
            writes.append(data)
            return r.fulfill(json="ok")
        replies={"calendar-login":dict(access_token="fake",expires_in=3600),"jr_my_role":role,"jr_theme":"light",
             "jr_calendar_v3":dict(rights=dict(flags=[False,True,True,False]),catalog=catalog,
                slots=[dict(SLOT,allowed_activities=['Starší název','Jiné'],other_label="Vlastní program",own=role=="gabriela")]),
             "jr_notifications":dict(unread=0),"jr_plans":dict(items=[],lists=[],news=[]),"jr_slot_ideas":[]}
        if name not in replies:
            errors.append(name)
            return r.abort()
        return r.fulfill(json=replies[name])
    page.route("**/*",route)
    page.goto(SITE)
    page.fill("#person",role)
    page.click("#submit")
    page.fill("#pin","12345678")
    page.click("#submit")
    loc=page.locator
    expect(loc("#detail article")).to_contain_text("Starší název")
    page.click("#settings")
    page.click("#openActivities")
    expect(loc("#defaults input")).to_have_count(4)
    page.check('#defaults [value="0"]')
    page.click("#defaults button")
    expect(loc("#activityStatus")).to_have_text("Uloženo.")
    def shot(name):
        assert page.evaluate("activities.scrollWidth <= activities.clientWidth && document.documentElement.scrollWidth <= innerWidth")
        if width==390 and os.getenv("SHOTS"):
            page.mouse.move(0,0)
            page.screenshot(path=Path(os.environ["SHOTS"])/(name+".png"))
    shot("predvolby")
    page.click('[data-mode=shared]')
    shot("katalog")
    page.click('[data-edit="2"]')
    page.fill("#activityName","Představení")
    page.uncheck(".enabledActivity input")
    page.click("#editActivity .primary")
    expect(loc('[data-edit="2"]')).to_contain_text("Vypnuto")
    page.click("[data-new]")
    page.fill("#activityName",'<b>Výlet</b> & "Kino"')
    page.click("#editActivity .primary")
    expect(loc('[data-edit="5"]')).to_contain_text("<b>Výlet</b>")
    assert not loc("#activityBody b").count()
    page.click("#closeActivities")
    expect(loc("#detail article")).to_contain_text("Starší název")
    if role=="gabriela":
        expect(loc("#offerChoices input:checked")).to_have_count(2)
        expect(loc('#offerChoices [value="2"]')).to_have_count(0)
        page.uncheck('#offerChoices [value="0"]')
        page.check('#offerChoices [value="5"]')
        page.click("#add .primary")
        expect(loc("#notice")).to_have_text("Uloženo.")
        assert writes[0]["p_ids"]==["1","5"] and writes[0]["p_version"]==3
        assert catalog["defaults"]==["0","1"]
    else:
        page.click("[data-id=slot]")
        expect(loc("#book")).to_contain_text("Vlastní program")
        page.click('#book label:has([name=activity][value="Jiné"])')
        page.fill("#activityOther","Demo")
        loc('#book label:has([name=place])').first.click()
        page.click("#book .primary")
        expect(loc("#notice")).to_have_text("Rezervace je potvrzená.")
        assert writes[0]["p_activities"]==["Jiné"] and writes[0]["p_activity_other"]=="Demo"
    assert not errors,errors
    page.close()
    print("PASS",role,width)

if __name__=="__main__":
    with sync_playwright() as pw:
        browser=pw.chromium.launch(executable_path=shutil.which("chromium"))
        for size,user in [(390,"gabriela"),(320,"daniel"),(1366,"gabriela")]:
            scenario(browser,size,user)
        browser.close()
