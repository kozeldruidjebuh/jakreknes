"""Private stock in the actual app. All requests intercepted, synthetic identities only."""
from regression import ROOT, SITE, shutil, sync_playwright, expect, urlsplit
from overview import uid
from workflows import Server


def scenario(browser, width, backend=None):
    page=browser.new_page(viewport=dict(width=width,height=820),service_workers='block')
    page.set_default_timeout(6000)
    errors,writes=[],[]
    drafts,stock,receipts=Server(),{},{}
    page.on('pageerror',lambda e: errors.append(str(e)))
    page.add_init_script("window.bad=[];document.addEventListener('securitypolicyviolation',e=>bad.push(e.violatedDirective))")
    lost=True
    stale=False
    def mock(action,d):
        if action in ('save','active'):
            if d['request'] not in receipts:
                assert d['expected']==stock.get(d['id'],{}).get('rev',0)
                row=dict(stock.get(d['id'],{}),**d)
                row.update(rev=d['expected']+1,stale=False)
                if d.get('idea'):
                    row.update(title='Společný film',note='')
                stock[d['id']]=row
                receipts[d['request']]=dict(id=row['id'],rev=row['rev'],active=row['active'])
            return receipts[d['request']]
        if action=='get':
            rows=[stock[d['id']]]
        else:
            assert action=='list'
            rows=[r for r in stock.values() if (d['include_inactive'] or r['active']) and d['query'] in r['title']]
        return dict(count=len(rows),items=rows[d["offset"]:d["offset"]+d["limit"]] if action=="list" else rows)
    def route(r):
        nonlocal lost
        path=urlsplit(r.request.url).path[1:]
        if r.request.url.startswith(SITE):
            return r.fulfill(path=ROOT/(path or 'index.html'))
        name=path.split('/')[-1]
        data=r.request.post_data_json
        if name in ['jr_gifts','jr_drafts']:
            action,d=data['p_action'],data['p_data']
            if name=='jr_gifts' and action in ('save','active'):
                writes.append(d)
            result=backend(name,action,d) if backend else (mock(action,d) if name=='jr_gifts' else drafts.rpc(action,d))
            if name=='jr_gifts' and action=='save' and lost:
                lost=False
                return r.abort()
            if stale and name=='jr_gifts' and action=='get':
                result=dict(items=[dict(result['items'][0],rev=999)],count=1)
            return r.fulfill(json=result)
        if name=='jr_browser_v2':
            assert not data['p_include_private']
            rows=dict(groups=[dict(id=uid(3),name='Kultura',private=False)],
                lists=[dict(id=uid(4),name='Filmy',group_name='Kultura',group_id=uid(3),private=False)],
                templates=[dict(kind='film',version=1,name='Film',fields=[],private=False)],
                items=[dict(id=uid(6),rev=2,content_rev=3,title='Společný film',private=False,
                    list_id=uid(4),list_name='Filmy',group_id=uid(3),group_name='Kultura',
                    state='open',daniel='yes',gabriela='yes',profile=dict(kind='film',version=1,values={},usage='once'))])[data['p_scope']]
            return r.fulfill(json=dict(rows=rows,count=len(rows)))
        replies={'calendar-login':dict(access_token='fake',expires_in=3600),'jr_my_role':'daniel',
                 'jr_theme':'light','jr_calendar_v3':dict(slots=[],agenda=[],attachments=[]),
                 'jr_notifications':dict(unread=0),'jr_tasks':dict(items=[],more=False),
                 'jr_rewards':dict(items=[],more=False),'logout':{}}
        if name not in replies:
            errors.append(name)
            return r.abort()
        return r.fulfill(json=replies[name])
    page.route('**/*',route)
    page.goto(SITE)
    page.fill('#person','daniel')
    page.click('#submit')
    page.fill('#pin','12345678')
    page.click('#submit')
    page.click('#showTasks')
    page.click('[data-action=earned]')
    page.click('[data-action=stock]')
    loc=page.locator
    root=loc('.gift-stock')
    editor=loc('.gift-editor')
    def click(area,label):
        area.get_by_role('button',name=label,exact=True).click()
    def advance():
        if width<=760:click(editor,'Další')
    expect(root.locator('select')).to_have_value('active')
    click(root,'Nový dárek')
    editor.locator('[name=title]').fill('Čaj <test>')
    editor.locator('textarea').fill('Neděle')
    advance()
    editor.locator('[data-icon-picker]').click()
    page.click('[data-choice=heart]')
    click(editor,'Uložit koncept')
    expect(editor).to_contain_text('Koncept uložen')
    click(editor,'Zavřít')
    assert not writes
    click(root,'Koncepty dárků')
    page.click('.wf-list button')
    expect(editor.locator('[name=icon]')).to_have_value('heart')
    expect(editor.locator('[name=title]')).to_have_value('Čaj <test>')
    advance()
    click(editor,'Uložit dárek')
    click(editor,'Ověřit odeslání')
    expect(root.locator('article')).to_contain_text('Čaj <test>')
    expect(root.locator('test')).to_have_count(0)
    assert len(writes)==2 and writes[0]==writes[1] and writes[0]['icon']=='heart'
    if not backend:assert drafts.row is None
    click(root,'Deaktivovat')
    expect(root.locator('article')).to_have_count(0)
    root.locator('select').select_option('all')
    expect(root.locator('article')).to_contain_text('Neaktivní')
    click(root,'Aktivovat')
    expect(root.locator('article')).to_contain_text('v3')
    stale=True
    click(root,'Upravit')
    expect(root).to_contain_text('novější verzi')
    expect(editor).to_have_count(0)
    stale=False
    click(root,'Upravit')
    editor.locator('[name=title]').fill('Čaj o páté')
    editor.locator('textarea').fill('Pátek')
    advance()
    advance()
    click(editor,'Uložit dárek')
    expect(root.locator('article')).to_contain_text('v4')
    assert writes[-1]['expected']==3 and writes[-1]['note']=='Pátek'
    click(root,'Nový dárek')
    editor.locator('select').select_option('idea')
    click(editor,'Vybrat společný nápad')
    page.click('.ib-card')
    page.click('[data-do=pick]')
    advance()
    advance()
    click(editor,'Uložit dárek')
    expect(root.locator('article')).to_have_count(2)
    assert writes[-1]['idea']==uid(6) and writes[-1]['version']==3 and 'title' not in writes[-1]
    for theme in ['light','nature','dark']:
        page.evaluate('t=>document.body.dataset.theme=t',theme)
        assert root.evaluate('el=>el.scrollWidth<=el.clientWidth+1')
    root.screenshot(path=f'/tmp/gifts-{width}.png')
    root.locator('input').fill('film')
    click(root,'Hledat')
    expect(root.locator('article')).to_have_count(1)
    expect(root).to_contain_text('1–1 z 1')
    click(root,'Zavřít')
    page.click('[data-action=stock]')
    expect(root.locator('select')).to_have_value('active')
    expect(root.locator('article')).to_have_count(2)
    click(root,'Zavřít')
    if not backend:
        for i in range(21):
            stock[uid(90+i)]=dict(id=uid(90+i),title=f'Dárek {i}',icon='gift',active=True,rev=1)
        page.expose_function('stockRpc',mock)
        page.evaluate('''async () => {
            const {openGiftStock}=await import('./src/gift-stock.js');
            const auth={current:{},rpc:(_,args)=>stockRpc(args.p_action,args.p_data)};
            window.chosen=openGiftStock(auth,{}, {pick:true});
        }''')
        expect(root).to_contain_text('1–20 z 23')
        click(root,'Další')
        expect(root).to_contain_text('21–23 z 23')
        click(root,'Předchozí')
        expect(root.locator('article')).to_have_count(20)
        click(root.locator('article').first,'Vybrat')
        choice=page.evaluate('chosen')
        assert choice==dict(id=writes[0]['id'],rev=4,icon='heart',title='Čaj o páté',include_inactive=False)
    assert not errors,errors
    assert not page.evaluate('bad')
    page.close()
    print('PASS',width,flush=True)


if __name__=='__main__':
    with sync_playwright() as pw:
        browser=pw.chromium.launch(executable_path=shutil.which('chromium'))
        for width in [320,390,1366]:
            scenario(browser,width)
        browser.close()
