"""Both parent screens in Chromium, using synthetic data and intercepted requests."""
from regression import SITE, ROOT, shutil, sync_playwright, expect, urlsplit
from overview import uid


def scenario(browser, width, backend=None, targets=None):
    task_id, node, tree = targets or (uid(2), uid(3), uid(4))
    page = browser.new_page(viewport=dict(width=width, height=800), service_workers='block')
    page.set_default_timeout(6000)
    errors, writes, stock, cards = [], [], {}, {}
    page.on('pageerror', lambda e: errors.append(str(e)))
    page.on('dialog', lambda d: d.accept())
    version = dict(name='Výlet', version=1, description='Najít cestu', conditions='')
    task = dict(id=task_id, rev=2, issuer='daniel', assignee='gabriela', mine=True,
                state='accepted', actions=[], current=version, versions=[version], history=[dict(action='accept',version=1,actor='gabriela',at=0)])
    goal = dict(id=node, version=1, x=0, y=0, parents=[], position=dict(x=0,y=0),
                body=dict(title='První výlet', description='', icon='map', rule=dict(kind='manual')))
    graph = dict(id=tree, name='Cestování', rev=4, nodes=[goal], pending=[], editable=False)
    progress = dict(tree=tree, rev=4, items=[dict(id=node, version=1, state='open',
                                                   manual=True, target=1, amount=0)])
    def mock(name, op, d):
        if name=='jr_gifts':
            if op=='save':
                assert d['id'] not in stock
                stock[d['id']]=dict(d,rev=1)
                return dict(id=d['id'],rev=1,active=d['active'])
            if op=='get':
                return dict(items=[stock[d['id']]],count=1)
            assert op=='list'
            rows=[r for r in stock.values() if r['active'] or d['include_inactive']]
            return dict(items=rows,count=len(rows))
        if op=='promise':
            item=d['items'][0]
            row=stock[item['gift']]
            key=d['request']
            cards[key]=dict(id=key,target=d.get('task',d.get('node')),mine=True,
                visibility=item['visibility'],promise=dict(title=row['title'],icon=row['icon'],note=''))
            return dict(ids=[key])
        if op=='get':return cards[d['id']]
        assert op=='list'
        return dict(items=[r for r in cards.values() if r['target']==d['target']],more=False)

    def route(r):
        path=urlsplit(r.request.url).path[1:]
        if r.request.url.startswith(SITE):
            return r.fulfill(path=ROOT/(path or 'index.html'))
        name=path.split('/')[-1]
        replies={'calendar-login':dict(access_token='fake',expires_in=900),'jr_my_role':'daniel',
                 'jr_theme':'light','jr_calendar_v3':dict(slots=[],agenda=[],attachments=[]),
                 'jr_notifications':dict(unread=0),'jr_progress':progress,'logout':{}}
        if name in replies:return r.fulfill(json=replies[name])
        data=r.request.post_data_json
        op,d=data['p_action'],data['p_data']
        if name=='jr_tasks':
            return r.fulfill(json=task if op=='get' else dict(items=[task] if op=='list' else [],more=False))
        if name=='jr_goals' and op!='promise':
            return r.fulfill(json=graph if op=='get' else dict(items=[graph]))
        if name not in ['jr_gifts','jr_rewards','jr_goals']:
            errors.append(name)
            return r.abort()
        result=(backend or mock)(name,op,d)
        if op in ['save','promise']:
            writes.append((name,d))
            if op=='promise' and name=='jr_rewards' and len(writes)==2:return r.abort()
        return r.fulfill(json=result)

    page.route('**/*',route)
    page.goto(SITE)
    page.fill('#person','daniel')
    page.click('#submit')
    page.fill('#pin','12345678')
    page.click('#submit')
    page.click('#showTasks')
    page.click('.tb-card')
    loc=page.locator
    dialog=loc('.rw-dialog')
    visibility=dialog.locator('[name=visibility]')
    editor=loc('.gift-editor')
    picker=loc('.gift-stock')
    page.click('[data-rw=add]')
    def create(title):
        page.click('[data-rw=create]')
        editor.locator('[name=title]').fill(title)
        if width<=760:
            for _ in range(2):editor.get_by_role('button',name='Další',exact=True).click()
        editor.get_by_role('button',name='Uložit dárek',exact=True).click()
        expect(dialog.locator('.rw-selection')).to_contain_text(title)
    def pick():
        page.click('[data-rw=stock]')
        expect(picker.locator('select')).to_have_value('active')
        expect(picker.locator('article')).to_have_count(1)
        picker.get_by_role('button',name='Vybrat',exact=True).click()
    visibility.select_option('hidden')
    create('Čaj o páté')
    expect(visibility).to_have_value('hidden')
    page.click('[data-rw=close]')
    assert len(writes)==1 and writes[0][0]=='jr_gifts'
    page.click('[data-rw=add]')
    visibility.select_option('surprise')
    pick()
    page.click('[data-rw=create]')
    editor.get_by_role('button',name='Zavřít',exact=True).click()
    expect(dialog).to_contain_text('Čaj o páté')
    expect(visibility).to_have_value('surprise')
    page.click('.rw-dialog form .primary')
    page.click('[data-rw=retry]')
    expect(dialog).to_contain_text('Odměna je přislíbená.')
    assert writes[1]==writes[2]
    page.click('[data-rw=close]')
    page.click('#showGoals')
    page.click('#goalBoard [data-rw=add]')
    visibility.select_option('hidden')
    pick()
    create('Večeře pro dva')
    expect(visibility).to_have_value('hidden')
    expect(dialog).to_contain_text('První výlet')
    assert dialog.evaluate('el=>el.scrollWidth<=el.clientWidth+1')
    dialog.screenshot(path=f'/tmp/assignment-{width}.png')
    page.click('.rw-dialog form .primary')
    expect(dialog).to_contain_text('Odměna je přislíbená.')
    assert len(writes)==5
    for i,j,name,mode in [(0,1,'jr_rewards','surprise'),(3,4,'jr_goals','hidden')]:
        assert writes[i][0]=='jr_gifts' and writes[j][0]==name
        d=writes[j][1]
        assert d['items']==[dict(gift=writes[i][1]['id'],rev=1,include_inactive=False,visibility=mode)]
        if i:assert d['node']==node and d['tree']==tree and d['rev']==4
        else:assert d['task']==task_id and d['rev']==2
    if not backend:
        page.click('[data-rw=close]')
        page.click('#goalBoard [data-rw=add]')
        page.click('[data-rw=stock]')
        expect(picker.locator('article')).to_have_count(2)
        inactive=next(iter(stock.values()))
        inactive.update(active=False,rev=2)
        picker.locator('select').select_option('all')
        expect(picker.locator('article').first).to_contain_text('Neaktivní')
        picker.locator('article').first.get_by_role('button',name='Vybrat',exact=True).click()
        expect(dialog).to_contain_text('Verze 2 · Neaktivní')
        page.click('[data-rw=remove]')
        expect(dialog.locator('form .primary')).to_be_disabled()
        page.click('[data-rw=stock]')
        expect(picker.locator('select')).to_have_value('active')
        expect(picker.locator('article')).to_have_count(1)
        list(stock.values())[1]['rev']=3
        picker.get_by_role('button',name='Vybrat',exact=True).click()
        expect(picker).to_contain_text('novější verzi')
        assert len(writes)==5
    assert not errors,errors
    page.close()
    print('PASS',width,flush=True)


if __name__=='__main__':
    with sync_playwright() as pw:
        browser=pw.chromium.launch(executable_path=shutil.which('chromium'))
        for width in [320,390,1366]:scenario(browser,width)
        browser.close()
