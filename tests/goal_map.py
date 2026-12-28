"""Offline routes, editorial controls and progress on the map."""
from regression import SITE, ROOT, shutil, sync_playwright, expect, urlsplit
from overview import uid


def scenario(browser, width, editable=True, scheme='map'):
    p=browser.new_page(viewport=dict(width=width,height=890),has_touch=width<760,service_workers='block')
    p.set_default_timeout(5000)
    errors,writes=[],[]
    p.on('pageerror', lambda e: errors.append(str(e)))
    p.add_init_script("window.bad=[];document.addEventListener('securitypolicyviolation',e=>bad.push(e.violatedDirective))")
    spec=[
        ('První krok','flag',0,120,[],'achieved'),
        ('Piknik','fork-knife',260,0,[1],'open'),
        ('Rozhledna','mountains',260,240,[1],'achieved'),
        ('Pod stan','tent',520,120,[2,3],'locked'),
        ('Hvězdárna','star',520,360,[2,3],'pending'),
    ]
    nodes,items=[],[]
    for i,(name,icon,x,y,parents,state) in enumerate(spec,1):
        nodes.append(dict(id=uid(i),version=1,layout=2,side=i==5,position=dict(x=x,y=y),
                          parents=list(map(uid,parents)),gate='any' if i==5 else 'all',
                          body=dict(title=name,icon=icon,description='Společná cesta',rule=dict(kind='manual'))))
        items.append(dict(id=uid(i),version=1,state=state,manual=True,amount=int(state=='achieved'),
                          target=1,achieved='2025-01-01',claim=None if state!='pending' else dict(mine=True)))
    tree=dict(id=uid(20),rev=6,name='Za obzor',scheme=scheme,editable=editable,
              owner=None if editable else 'gabriela',nodes=nodes,pending=[])
    def route(r):
        path=urlsplit(r.request.url).path[1:]
        if r.request.url.startswith(SITE):
            return r.fulfill(path=ROOT/(path or 'index.html'))
        name=path.split('/')[-1]
        data=r.request.post_data_json
        op=data.get('p_action')
        replies={'calendar-login':dict(access_token='fake',expires_in=900),'jr_my_role':'daniel',
                 'jr_theme':'light','jr_calendar_v3':dict(slots=[],agenda=[],attachments=[]),
                 'jr_notifications':dict(unread=0),'logout':{}}
        if name in replies:return r.fulfill(json=replies[name])
        if name=='jr_goals':
            if op=='list':return r.fulfill(json=dict(items=[tree]))
            if op=='get':return r.fulfill(json=tree)
            if op=='move':
                writes.append(data['p_data'])
                return r.fulfill(json=dict(layout=3))
        if name=='jr_progress' and op=='tree':
            return r.fulfill(json=dict(tree=tree['id'],rev=6,items=items))
        if name=='jr_rewards' and op=='list':
            return r.fulfill(json=dict(items=[],more=False))
        errors.append((name,op))
        return r.abort()
    p.route('**/*',route)
    p.goto(SITE)
    p.fill('#person','daniel')
    p.click('#submit')
    p.fill('#pin','12345678')
    p.click('#submit')
    p.click('#showGoals')
    loc=p.locator
    expect(loc('.gm-stop')).to_have_count(5)
    expect(loc('.gm-route')).to_have_count(6)
    expect(loc('.gm-branch')).to_have_count(2)
    expect(loc('.gm-summary')).to_contain_text('Splněno 2 z 5 · Zamčeno 1')
    expect(loc('.gm-map [data-rw], .gm-map .rw-icon')).to_have_count(0)
    expect(loc('.gm-map .gc-node[aria-pressed=true]')).to_contain_text('Piknik')
    if scheme=='rpg':
        expect(loc('.gm-rpg')).to_have_count(1)
        expect(loc('.gm-scenery')).to_have_count(0)
        expect(loc('.gc-scheme')).to_contain_text('RPG strom')
        assert loc('.gm-open').bounding_box()['y'] < loc('.gm-achieved').first.bounding_box()['y']
        assert loc('.gm-route path').evaluate_all("paths=>paths.every(p=>p.getAttribute('d').includes(' L'))")
    for theme in ['light','nature','dark']:
        p.evaluate('t=>document.body.dataset.theme=t',theme)
        assert p.evaluate('document.documentElement.scrollWidth<=innerWidth')
        if editable:p.screenshot(path=f'/tmp/{scheme}-{width}-{theme}.png')
    if width<760:
        loc('.gm-locked').tap()
        expect(loc('.gc-detail')).to_contain_text('Pod stan')
    p.click('[data-zoom=fit]')
    assert loc('.gm-map').evaluate('s=>[...s.querySelectorAll(".gm-stop")].every(b=>{const r=b.getBoundingClientRect(),a=s.getBoundingClientRect();return r.left>=a.left&&r.right<=a.right&&r.top>=a.top&&r.bottom<=a.bottom-50})')
    before=loc('output[aria-label="Zvětšení"]').inner_text()
    p.click('[data-zoom=plus]')
    assert before!=loc('output[aria-label="Zvětšení"]').inner_text()
    p.select_option('[data-find-goal]',uid(5))
    expect(loc('.gc-detail')).to_contain_text('Stačí jeden z cílů')
    expect(loc('.gc-parent')).to_have_count(2)
    expect(loc('.gm-pending')).to_be_focused()
    p.select_option('[data-find-goal]',uid(4))
    expect(loc('.gc-detail')).to_contain_text('Vyžaduje všechny cíle')
    loc('.gc-parent').first.click()
    expect(loc('.gm-open')).to_be_focused()
    assert not writes
    p.click('[data-mode=move]')
    expect(loc('.ge-port:visible')).to_have_count(5)
    old=loc('.gm-route path').first.get_attribute('d')
    loc('.gm-open').press('ArrowRight')
    if editable:
        expect(loc('.gc-status')).to_have_text('Poloha uložena.')
        assert len(writes)==1 and set(writes[0])=={'node','tree','layout','position','request'}
        assert writes[0]['node']==uid(2) and writes[0]['layout']==2
        assert old!=loc('.gm-route path').first.get_attribute('d')
        if scheme=='rpg':
            assert writes[0]['position']==dict(x=260,y=9)
            if width==1366:
                box=loc('.gm-open .gm-disc').bounding_box()
                x,y=box['x']+box['width']/2,box['y']+box['height']/2
                p.mouse.move(x,y)
                p.mouse.down()
                p.mouse.move(x,y-24,steps=6)
                p.mouse.up()
                expect(loc('.gc-status')).to_have_text('Poloha uložena.')
                assert len(writes)==2 and writes[1]['layout']==3
                assert writes[1]['position']['x']>260 and writes[1]['position']['y']==9
        p.click('[data-links]')
        expect(loc('dialog[open] [name=parent]:checked')).to_have_count(1)
        expect(loc('dialog[open] [name=parent][value="'+uid(4)+'"]')).to_have_count(0)
        p.keyboard.press('Escape')
        p.click('[data-edit-goal]')
        expect(loc('dialog[open] [name=title]')).to_have_value('Piknik')
        if width<761:
            loc('dialog[open]').get_by_role('button',name='Další',exact=True).click()
        expect(loc('dialog[open] [name=description]')).to_have_value('Společná cesta')
    else:
        expect(loc('[data-links]')).to_have_count(0)
        p.click('[data-follow]')
        dlg=loc('dialog.workflow[open]')
        dlg.locator('[name=title]').fill('Kavárna')
        dlg.locator('[data-icon-picker]').click()
        p.click('[data-choice=flag]')
        expect(dlg.locator('[name=title]')).to_have_value('Kavárna')
        def advance():dlg.get_by_role('button',name='Další',exact=True).click()
        advance()
        advance()
        expect(dlg.locator('[name=description]')).to_be_visible()
        dlg.locator('[name=description]').fill('Vybrat společně kavárnu.')
        advance()
        expect(dlg.locator('[name=parent]:checked')).to_have_count(1)
        advance()
        expect(dlg.locator('.wf-review')).to_contain_text('schválení')
        expect(dlg.locator('.wf-review')).to_contain_text('Piknik')
        assert not writes
    assert not errors and not p.evaluate('bad'), errors
    p.close()
    print('PASS',scheme,width,editable,flush=True)


if __name__=='__main__':
    with sync_playwright() as pw:
        browser=pw.chromium.launch(executable_path=shutil.which('chromium'))
        for width in [1366,320,390]:scenario(browser,width)
        scenario(browser,390,False)
        for width in [1366,320,390]:scenario(browser,width,scheme='rpg')
        scenario(browser,390,False,'rpg')
        browser.close()
