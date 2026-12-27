"""Use an isolated Chromium page, synthetic calendar and intercepted requests."""
from regression import ROOT, SITE, shutil, sync_playwright, expect, urlsplit


def scenario(browser, width, touch):
    page = browser.new_page(viewport=dict(width=width,height=740), has_touch=touch,
                            is_mobile=touch, service_workers='block')
    page.set_default_timeout(6000)
    page.clock.set_fixed_time('2030-01-15T08:00:00Z')
    errors, requests, writes = [], [], []
    page.on('pageerror', lambda e: errors.append(str(e)))
    page.add_init_script("window.bad=[];document.addEventListener('securitypolicyviolation',e=>bad.push(e.violatedDirective))")
    stamp=lambda hour:f'2030-01-15T{hour:02d}:00:00Z'
    item=dict(id='slot',starts_at=stamp(15),ends_at=stamp(17),booked=True,
              activities=['Film'],location='Braník',allowed_activities=['Film'])
    body=dict(start=stamp(15),end=stamp(17),activities=['Film'],place='Braník',ideas=[])
    snapshot=dict(rights=dict(flags=[True]*4),slots=[item],agenda=[],attachments=[],alternatives=True,
                  catalog=dict(version=1,items=[dict(id='1',label='Film',active=True,custom=False)],defaults=['1']),bookings=[dict(id='slot',body=body,rev=2)])
    replies={'calendar-login':dict(access_token='fake',expires_in=3600),'jr_my_role':'daniel',
             'jr_calendar_v3':snapshot,'jr_notifications':dict(unread=0),'jr_theme':'light',
             'jr_alternatives':[],'jr_offer_merges':[],'jr_series_collisions':[]}
    conflict=False
    def route(r):
        path=urlsplit(r.request.url).path[1:]
        if r.request.url.startswith(SITE):
            return r.fulfill(path=ROOT/(path or 'index.html'))
        name=path.split('/')[-1]
        data=r.request.post_data_json
        if name=='jr_collision_preview':
            requests.append(data)
            src=dict(id='slot',kind='booking',rev=dict(change=2),hits=list(range(1,len(data['p_windows'])+1)),state='confirmed',
                     start=stamp(15),end=stamp(17),body=body)
            other=dict(src,id='other',hits=[len(data['p_windows'])],start=stamp(17),end=stamp(18))
            return r.fulfill(json=dict(windows=data['p_windows'],rights=dict(offer=True,book=True),sources=[src,other] if conflict else [src],pending=[]))
        if name=='jr_booking':
            writes.append(data)
            return r.fulfill(status=400,json=dict(code='P0001',message='Rezervace se změnila.'))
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
    loc=page.locator
    dialog=loc('.collision')
    session=page.context.new_cdp_session(page)
    def drag(mode,offset,cancel=False):
        handle=loc('[data-adjust='+mode+']')
        expect(handle).to_be_visible()
        handle.evaluate("b=>b.scrollIntoView({block:'center'})")
        rect=handle.bounding_box()
        x,y=rect['x']+rect['width']/2,rect['y']+rect['height']/2
        if touch:
            def send(kind,points):
                session.send('Input.dispatchTouchEvent',dict(type='touch'+kind,touchPoints=points))
            send('Start',[dict(x=x,y=y)])
            send('Move',[dict(x=x,y=y+offset)])
            send('Cancel' if cancel else 'End',[])
        else:
            page.mouse.move(x,y)
            page.mouse.down()
            page.mouse.move(x,y+offset,steps=4)
            if cancel:page.keyboard.press('Escape')
            page.mouse.up()
    drag('move',24,True)
    expect(dialog).to_have_count(0)
    drag('start',12)
    expect(dialog.get_by_label('Od',exact=True)).to_have_value('2030-01-15T16:15')
    expect(dialog.get_by_label('Do',exact=True)).to_have_value('2030-01-15T18:00')
    page.keyboard.press('Escape')
    drag('end',-24)
    expect(dialog.get_by_label('Do',exact=True)).to_have_value('2030-01-15T17:30')
    page.keyboard.press('Escape')
    assert not requests and not writes
    conflict=True
    drag('move',24)
    dialog.get_by_text('Zkontrolovat změnu').click()
    expect(dialog).to_contain_text('jiný potvrzený termín')
    expect(dialog.get_by_text('Odeslat ke schválení')).to_have_count(0)
    dialog.get_by_text('Připravit náhradu všech dotčených plánů').click()
    dialog.get_by_label('Film',exact=True).check()
    dialog.locator('select').select_option('Braník')
    dialog.get_by_text('Zkontrolovat obsah').click()
    expect(dialog.locator('article').filter(has_text='Po přijetí se zruší')).to_have_count(2)
    assert not writes
    page.keyboard.press('Escape')
    conflict=False
    loc('[data-adjust=move]').focus()
    page.keyboard.press('Enter')
    dialog.get_by_text('+15 min').click()
    dialog.get_by_text('Zkontrolovat změnu').click()
    expect(dialog).to_contain_text('16:15')
    assert not writes
    dialog.get_by_text('Odeslat ke schválení').click()
    expect(dialog).to_contain_text('Rezervace se změnila.')
    assert len(writes)==1 and writes[0]['p_action']=='propose' and writes[0]['p_rev']==2
    assert writes[0]['p_data']['start']=='2030-01-15T15:15:00.000Z'
    dialog.get_by_text('Zavřít').click()
    expect(loc('[data-entry=slot]')).to_contain_text('16:00–18:00')
    assert page.evaluate('document.documentElement.scrollWidth<=innerWidth')
    assert not errors,errors
    assert not page.evaluate('bad')
    loc('.adjustable').screenshot(path=f'/tmp/c17-{width}.png')
    page.close()
    print('PASS',width,flush=True)


if __name__=='__main__':
    with sync_playwright() as pw:
        browser=pw.chromium.launch(executable_path=shutil.which('chromium'))
        for width in [320,390,1366]:
            scenario(browser,width,width<760)
        browser.close()
