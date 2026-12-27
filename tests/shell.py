"""Render the signed-in shell using only intercepted local fixtures."""
from regression import ROOT, SITE, EVENT, SLOT, shutil, sync_playwright, expect, urlsplit
from pathlib import Path
import os

def scenario(browser):
    page=browser.new_page(viewport={"width":1400,"height":920},service_workers="block")
    page.set_default_timeout(12000)
    page.clock.set_fixed_time("2030-01-15T08:00:00Z")
    page.add_init_script("window.errors=[]; document.addEventListener('securitypolicyviolation',e=>errors.push(e.violatedDirective))")
    failures=[]
    page.on("pageerror",lambda e:failures.append(str(e)))
    mode=["light"]
    plans=dict(lists=[dict(id="list",name="Výlety a kultura")],items=[EVENT],news=[])
    for i,title in enumerate(["Večer v kině","Procházka kolem řeky","Sobotní brunch","Výlet k jezeru","Divadlo"]):
        day=f"2030-01-{[4,9,13,22,29][i]:02d}"
        plans["items"].append(dict(EVENT,id=str(i),title=title,starts_at=day+"T13:00:00Z",ends_at=day+"T15:00:00Z"))
    slots=[dict(SLOT,id=str(i)+"slot",starts_at=f"2030-01-{i:02d}T12:00:00Z",ends_at=f"2030-01-{i:02d}T14:00:00Z") for i in [3,7,15,19,23,26,30]]
    def route(r):
        path=urlsplit(r.request.url).path[1:]
        if r.request.url.startswith(SITE):
            return r.fulfill(path=ROOT/(path or "index.html"))
        name=path.split("/")[-1]
        data=r.request.post_data_json
        if name=="jr_theme":
            mode[0]=data.get("p_theme",mode[0])
            return r.fulfill(json=mode[0])
        replies={"calendar-login":dict(access_token="fake",expires_in=3600),"jr_my_role":"daniel",
                 "jr_calendar_v3":dict(rights=dict(flags=[False,True,True,False]),slots=slots),
                 "jr_slot_ideas":[],"jr_plans":plans,"jr_notifications":dict(unread=2)}
        if name not in replies:
            failures.append(name)
            return r.abort()
        return r.fulfill(json=replies[name])
    page.route("**/*",route)
    page.goto(SITE)
    page.fill("#person","Daniel")
    page.click("#submit")
    page.fill("#pin","12345678")
    page.click("#submit")
    loc=page.locator
    expect(loc("#badge")).to_have_text("2")
    def check(name,width):
        page.set_viewport_size(dict(width=width,height=920 if width>760 else 844))
        page.evaluate("document.fonts.ready")
        page.evaluate("scrollTo(0,0)")
        assert page.evaluate("document.documentElement.scrollWidth<=innerWidth && tabs.scrollWidth<=tabs.clientWidth+1"),(name,width)
        assert not failures and not page.evaluate("errors"),failures
        if os.getenv("SHOTS"):
            page.mouse.move(0,0)
            page.screenshot(path=Path(os.environ["SHOTS"])/(name+str(width)+".png"))
    check("calendar",1400)
    check("calendar",390)
    page.focus("#settings")
    page.keyboard.press("Enter")
    expect(loc("#preferences")).to_be_visible()
    page.focus('#themeOptions [data-theme=dark]')
    page.keyboard.press("Space")
    expect(loc("#themeStatus")).to_have_text("Motiv uložen.")
    check("settings",390)
    page.keyboard.press("Escape")
    expect(loc("#settings")).to_be_focused()
    page.reload()
    expect(loc("body")).to_have_attribute("data-theme","dark")
    check("dark",390)
    check("dark",1366)
    page.focus('[data-day="2030-01-15"]')
    page.keyboard.press("ArrowRight")
    expect(loc('[data-day="2030-01-16"]')).to_be_focused()
    page.keyboard.press("Enter")
    expect(loc('[data-day="2030-01-16"]')).to_be_focused()
    page.click("#today")
    page.click('.quickThemes [data-theme=nature]')
    expect(loc("#themeStatus")).to_have_text("Motiv uložen.")
    check("nature",1400)
    page.click("#showPlans")
    expect(loc("#board")).to_be_visible()
    page.wait_for_selector("#tabs:not([inert])")
    check("ideas",1366)
    plans["items"][0]["title"]="Příliš žluťoučký kůň "+"Řeřicha"*100
    plans["lists"][0]["name"]="Seznam"+"Nejdelší"*100
    page.click("#refresh")
    expect(loc("#ideas summary").first).to_contain_text("Řeřicha")
    for w in [1400,1024,768,390,320]:
        check("long",w)
        assert page.evaluate("[...document.querySelectorAll('#board section, #board article')].every(e=>e.scrollWidth<=e.clientWidth+1)")
    print("PASS themes, keyboard, CSP, long text and layout")
    page.close()

if __name__=="__main__":
    with sync_playwright() as pw:
        browser=pw.chromium.launch(executable_path=shutil.which("chromium"))
        scenario(browser)
        browser.close()
