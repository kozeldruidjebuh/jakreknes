"""Offline checks for ambiguous responses and paginated reads."""
from regression import SITE, ROOT, PLANS, shutil, sync_playwright, expect, urlsplit
from uuid import UUID


def scenario(browser, drafts=None):
    page = browser.new_page(viewport={"width": 320, "height": 700}, service_workers="block")
    page.set_default_timeout(6000)
    errors, writes, reads = [], [], []
    page.on("pageerror", lambda e: errors.append(str(e)))
    prompts = []
    page.on("dialog", lambda dialog: (prompts.append(dialog.message), dialog.dismiss()))
    category = dict(id=str(UUID(int=1)), name="Výlet", rev=1, active=True)
    version = dict(category=category["id"], name="Výlet", version=1, description="Najít cestu", conditions="")
    task = dict(id=str(UUID(int=2)), rev=1, issuer="alex", assignee="sam", mine=True,
                state="offered", actions=["cancel"], current=version, versions=[version],
                history=[dict(action="offer", version=1, actor="alex", at=0)])

    saved = {}
    def draft(op, data):
        if drafts:
            return drafts(op, data)
        if op == 'list': return dict(items=list(saved.values()))
        key=data['id']
        if op == 'save':
            saved[key]=dict(id=key,kind="task",status="ok",body=data["body"],rev=data["expected"]+1,
                            submission_id=str(UUID(int=100+data["expected"])),issues=[],updated_at="2026-01-01")
        if op == 'complete':
            return dict(id=key,status="completed",rev=saved.pop(key)["rev"])
        return saved[key]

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
        if name == 'jr_drafts':
            call=r.request.post_data_json
            return r.fulfill(json=draft(call['p_action'],call['p_data']))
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
        if action == 'change':
            writes.append(data)
            task['pending']=dict(version,version=3,description=data['p_data']['description'])
            return r.fulfill(json=dict(id=task['id']))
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
    dialog=page.locator('dialog.workflow[open]')
    def click(text):
        dialog.get_by_role('button',name=text,exact=True).click()
    def capture(name):
        assert dialog.evaluate('d=>d.scrollWidth<=d.clientWidth+1')
        dialog.screenshot(path='/tmp/task-'+name+'.png')
    desc=dialog.locator('[name=description]')
    cond=dialog.locator('[name=conditions]')
    desc.fill('   ')
    click('Další')
    expect(desc).to_be_visible()
    desc.fill(version["description"])
    page.keyboard.press('Escape')
    assert len(prompts)==1
    expect(desc).to_have_value(version['description'])
    expect(dialog.locator('legend:visible')).to_have_text('Zadání')
    capture('320')
    click('Další')
    cond.fill('Přibalit mapu')
    click('Zpět')
    expect(desc).to_have_value(version['description'])
    page.set_viewport_size(dict(width=1366,height=850))
    expect(cond).to_have_value('Přibalit mapu')
    capture('desktop')
    page.set_viewport_size(dict(width=390,height=820))
    click('Další')
    click('Další')
    expect(dialog.locator('.wf-review')).to_contain_text('Přibalit mapu')
    click('Nabídnout úkol')
    click('Ověřit odeslání')
    expect(page.locator(".tb-columns")).to_be_visible()
    assert len(writes)==2 and writes[0]==writes[1]
    task.update(state='accepted',actions=['change','cancel'],pending=dict(version,version=2,description='Původní návrh'))
    page.click('[data-action=back]')
    page.locator('.tb-card [data-action=detail], .tb-card[data-action=detail]').first.click()
    page.click('[data-action=change]')
    expect(desc).to_have_value('Původní návrh')
    desc.fill('Najít cyklotrasu')
    click('Další')
    cond.fill('Do 15 km')
    click('Uložit koncept')
    expect(dialog.locator('[role=status]')).to_contain_text('Koncept uložen')
    click('Zavřít')
    assert len(writes)==2 and len(prompts)==1
    expect(page.locator('.tb-columns')).to_contain_text('Původní návrh')
    page.click('[data-action=back]')
    category['rev']=2
    task['rev']=2
    page.click('[data-action=drafts]')
    dialog.locator('.wf-list button').first.click()
    expect(cond).to_have_value('Do 15 km')
    click('Zpět')
    expect(desc).to_have_value('Najít cyklotrasu')
    expect(dialog.locator('[name=category]')).to_have_value('')
    dialog.locator('[name=category]').select_option(category['id'])
    click('Další')
    expect(desc).to_be_visible()
    dialog.get_by_role('checkbox').check()
    click('Další')
    click('Další')
    capture('review')
    click('Nahradit návrh')
    assert len(writes)==2
    click('Uložit koncept')
    expect(dialog.locator('[role=status]')).to_contain_text('Koncept uložen')
    click('Nahradit návrh')
    expect(page.locator('.tb-proposal')).to_contain_text('Najít cyklotrasu')
    expect(page.locator('.tb-columns')).to_contain_text('Platné zadání · v1')
    payload=writes[2]['p_data']
    assert writes[2]['p_action']=='change' and payload['version']==1 and payload['rev']==2
    assert payload['categoryRev']==2 and payload['conditions']=='Do 15 km'
    assert draft('list',{})['items']==[]
    page.click("#showCal")
    expect(page.locator("#taskBoard")).to_be_empty()
    expect(page.locator("#tabs")).not_to_have_attribute("inert", "")
    assert not errors, errors
    page.close()


if __name__=="__main__":
    with sync_playwright() as pw:
        browser = pw.chromium.launch(executable_path=shutil.which("chromium"))
        scenario(browser)
        browser.close()
    print("PASS task pagination, retry and cleanup")
