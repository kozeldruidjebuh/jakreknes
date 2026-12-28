"""Gift navigation, scoped paging, use and notification links. Intercept every request."""
from regression import SITE, ROOT, shutil, sync_playwright, expect, urlsplit
from overview import uid


def scenario(browser, width, backend=None, reward=None):
    page = browser.new_page(viewport=dict(width=width,height=820),service_workers='block')
    page.set_default_timeout(9000)
    errors,seen,details=[],[],[]
    page.on('pageerror',lambda e: errors.append(str(e)))
    page.add_init_script("window.bad=[];document.addEventListener('securitypolicyviolation',e=>bad.push(e.violatedDirective))")
    stamp='2025-01-15T07:30:00Z'
    titles=['Čaj o páté','Večeře pro dva','Víkend v horách','Filmový večer']
    earned=[dict(id=uid(i+1),mine=False,visibility='open',origin='task',earned=stamp,
                 rev=0,source=None,state='available',promise=dict(title=titles[i%4],note=''))
            for i in range(21)]
    for i,r in enumerate(earned[1:]):
        r['promise']['icon']=['fork-knife','mountains','film-strip','coffee'][i%4]
    promised=[dict(id=uid(80),mine=True,visibility='hidden',origin='achievement',
                   state='promised',promise=dict(title='Výlet do Prahy',icon='train',note=''))]
    target=reward or earned[0]['id']
    notice=dict(id=uid(500),kind='reward.earned',object_id=target,revision=1,
                created_at=stamp,read_at=None,reaction='none',resolved_at=None)
    def mock(name,data):
        if name=='jr_gifts':return dict(items=[],count=0)
        if name=='jr_reward_overview':
            f=data['p_filters']
            assert set(f)<=set(['limit','offset','state','origin','query'])
            rows=promised if data['p_scope']=='promised' else earned
            rows=[r for r in rows if all(k not in f or f[k]==r['state' if k=='state' else 'origin']
                  for k in ('origin','state')) and f.get('query','') in r['promise']['title']]
            start=f['offset']
            end=start+f['limit']
            return dict(items=rows[start:end],count=len(rows),more=len(rows)>end)
        assert name=='jr_rewards'
        d=data['p_data']
        row=next(r for r in earned+promised if r['id']==d['id'])
        if data['p_action']=='report':
            assert d['signed'] and d['rev']==0
            row.update(rev=1,state='pending',claim=dict(mine=True,decision=None,details=d['details']))
            return dict(id=row['id'],rev=1)
        assert data['p_action']=='get'
        return row

    def route(r):
        path=urlsplit(r.request.url).path[1:]
        if r.request.url.startswith(SITE):
            return r.fulfill(path=ROOT/(path or 'index.html'))
        name=path.split('/')[-1]
        data=r.request.post_data_json
        replies={'calendar-login':dict(access_token='fake',expires_in=900),'jr_my_role':'gabriela',
                 'jr_theme':'light','jr_calendar_v3':dict(slots=[],agenda=[],attachments=[]),
                 'jr_tasks':dict(items=[],more=False),'logout':{}}
        if name in replies:return r.fulfill(json=replies[name])
        if name in ['jr_notifications','jr_inbox']:
            if data['p_action']=='seen':
                seen.append(data['p_id'])
                notice['read_at']=stamp
            return r.fulfill(json=dict(unread=int(not seen),items=[notice],more=False))
        if name in ['jr_gifts','jr_reward_overview','jr_rewards']:
            if name=='jr_rewards' and data['p_action']=='get':details.append(data['p_data']['id'])
            return r.fulfill(json=(backend or mock)(name,data))
        errors.append(name)
        return r.abort()

    page.route('**/*',route)
    page.goto(SITE)
    page.fill('#person','gabriela')
    page.click('#submit')
    page.fill('#pin','12345678')
    page.click('#submit')
    page.click('#showTasks')
    expect(page.locator('.tb-tabs button')).to_have_count(3)
    page.click('#showGifts')
    loc=page.locator
    expect(loc('#tabs > button:visible')).to_have_count(5)
    expect(loc('#showGifts')).to_have_attribute('aria-current','page')
    expect(loc('#giftBoard .gift-stock')).to_contain_text('nemáš aktivní')
    page.click('[data-gift-scope=promised]')
    expect(loc('#giftBoard .rw-card')).to_contain_text('Výlet do Prahy')
    page.click('[data-gift-scope=earned]')
    cards=loc('#giftBoard .rw-card')
    expect(cards).to_have_count(20)
    expect(loc('#giftBoard [role=status]')).to_have_text('1–20 z 21')
    for theme in ['nature','dark','light']:
        page.evaluate('t=>document.body.dataset.theme=t',theme)
        assert page.evaluate('document.documentElement.scrollWidth<=innerWidth && giftBoard.scrollWidth<=giftBoard.clientWidth+1')
    page.screenshot(path=f'/tmp/gift-board-{width}.png')
    page.get_by_role('button',name='Další',exact=True).click()
    expect(cards).to_have_count(1)
    page.click('#refresh')
    expect(loc('#giftBoard [role=status]')).to_have_text('21–21 z 21')
    page.select_option('#giftBoard [name=origin]','achievement')
    expect(cards).to_have_count(0)
    expect(loc('#giftBoard [role=status]')).to_contain_text('neodpovídá')
    page.select_option('#giftBoard [name=origin]','task')
    page.fill('#giftBoard [name=query]','Čaj')
    page.click('#giftBoard [type=submit]')
    expect(cards).to_have_count(6)
    page.click('#bell')
    page.click('.alertRow')
    page.get_by_role('button',name='Otevřít odměnu').click()
    expect(loc('.rw-dialog')).to_contain_text('Čaj o páté')
    assert seen==[notice['id']] and details==[target]
    page.click('[data-rw=use]')
    page.select_option('.rw-dialog [name=mode]','separate')
    for field,t in [('start','10'),('end','11')]:
        page.fill(f'.rw-dialog [name={field}]',f'2025-02-01T{t}:00')
    page.click('.rw-dialog form .primary')
    expect(loc('.rw-dialog')).to_contain_text('Čeká na druhé potvrzení')
    page.click('[data-rw=close]')
    page.select_option('#giftBoard [name=state]','pending')
    expect(cards).to_have_count(1)
    cards.first.click()
    expect(loc('[data-rw=withdraw]')).to_be_visible()
    assert details[-1]==target
    page.click('[data-rw=close]')
    page.click('#showCal')
    expect(loc('#giftBoard')).to_be_empty()
    assert not errors and not page.evaluate('bad'), errors
    page.close()
    print('PASS',width,flush=True)


if __name__=='__main__':
    with sync_playwright() as pw:
        browser=pw.chromium.launch(executable_path=shutil.which('chromium'))
        for width in [320,390,1366]:scenario(browser,width)
        browser.close()
