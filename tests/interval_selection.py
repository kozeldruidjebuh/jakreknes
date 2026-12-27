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
    snapshot = dict(rights=dict(flags=[True]*4), slots=[], agenda=[], attachments=[],
                    alternatives=True, catalog=dict(version=1,defaults=['1'],items=[
                        dict(id='1', label='Film', active=True, custom=False)]))
    replies = {'calendar-login':dict(access_token='fake',expires_in=3600),
               'jr_my_role':'daniel','jr_theme':'light','jr_calendar_v3':snapshot,
               'jr_offer_merges':[],'jr_alternatives':[],'jr_series_collisions':[],
               'jr_notifications':dict(unread=0)}
    def route(r):
        path = urlsplit(r.request.url).path[1:]
        if r.request.url.startswith(SITE):
            return r.fulfill(path=ROOT/(path or 'index.html'))
        name=path.split('/')[-1]
        requests.append(name)
        if name=='jr_collision_preview':
            return r.fulfill(json=dict(sources=[],pending=[]))
        if name=='jr_catalog_slot':
            writes.append(r.request.post_data_json)
            snapshot['rights']['flags']=[False]*4
            return r.fulfill(json=dict(id='saved'))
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
    track=loc('.range-track')
    expect(track).to_be_visible()
    page.evaluate('document.fonts.ready')
    start,end=loc('#add [name=Od]'),loc('#add [name=Do]')
    scale=loc('#intervalSelection select')
    use=loc('[data-use]')
    start.select_option('17:45')
    loc('#offerChoices input').first.uncheck()
    session=page.context.new_cdp_session(page)
    def center():
        track.evaluate("e=>e.scrollIntoView({block:'center'})")
        return track.bounding_box()
    def drag(a,b,cancel=False,vertical=False):
        rect=center()
        x=lambda n: round(rect['x']+rect['width']*n/32)
        y=round(rect['y']+rect['height']/2)
        if touch:
            def send(kind,points):
                session.send('Input.dispatchTouchEvent',dict(type='touch'+kind,touchPoints=points))
            send('Start',[dict(x=x(a),y=y)])
            for i in range(1,7):
                send('Move',[dict(x=x(a+(b-a)*i/6),y=y-i*16 if vertical else y)])
            send('Cancel' if cancel else 'End',[])
        else:
            page.mouse.move(x(a),y)
            page.mouse.down()
            page.mouse.move(x(b),y,steps=6)
            if cancel:
                page.keyboard.press('Escape')
            page.mouse.up()
    drag(8,16,cancel=True)
    expect(use).to_be_hidden()
    expect(start).to_have_value('17:45')
    if touch:
        center()
        top=page.evaluate('scrollY')
        drag(12,12,vertical=True)
        page.wait_for_function('previous=>scrollY>previous+10',arg=top)
        page.wait_for_timeout(450)
        expect(use).to_be_hidden()
        expect(start).to_have_value('17:45')
    drag(20,9)
    expect(loc('#intervalSelection [role=status]')).to_contain_text('18:15 – 21:00')
    expect(start).to_have_value('17:45')
    loc('[data-discard]').click()
    expect(use).to_be_hidden()
    scale.select_option('20')
    drag(13,22)
    expect(loc('#intervalSelection [role=status]')).to_contain_text('23:15 – 01:30')
    assert page.evaluate('document.documentElement.scrollWidth<=innerWidth')
    loc('#intervalSelection').screenshot(path=f'/tmp/c16-{width}.png')
    use.click()
    expect(start).to_be_focused()
    expect(start).to_have_value('23:15')
    expect(end).to_have_value('01:30')
    expect(loc('#add [name=dateDo]')).to_have_value('2030-01-16')
    expect(loc('#offerChoices input').first).not_to_be_checked()
    loc('[data-manual]').focus()
    page.keyboard.press('Enter')
    expect(start).to_be_focused()
    page.keyboard.press('ArrowDown')
    expect(start).to_have_value('23:30')
    assert not writes and 'jr_collision_preview' not in requests
    loc('#offerChoices input').first.check()
    loc('#add .primary').click()
    expect(loc('#notice')).to_have_text('Uloženo.')
    assert len(writes)==1 and requests.count('jr_collision_preview')==1
    assert writes[0]['p_start']=='2030-01-15T22:30:00.000Z'
    assert writes[0]['p_end']=='2030-01-16T00:30:00.000Z'
    expect(track).to_have_count(0)
    page.click('[data-day="2030-01-14"]')
    expect(track).to_have_count(0)
    assert not errors, (errors,requests)
    assert not page.evaluate('bad')
    page.close()
    print('PASS',width,'touch' if touch else 'mouse',flush=True)


if __name__=='__main__':
    with sync_playwright() as pw:
        browser=pw.chromium.launch(executable_path=shutil.which('chromium'))
        for width in [320,390,1366]:
            scenario(browser,width,width<760)
        browser.close()
