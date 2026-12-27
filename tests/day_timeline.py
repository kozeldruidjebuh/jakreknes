"""Synthetic calendar with overlapping offers and pending decisions."""
from regression import SITE, ROOT, SLOT, shutil, sync_playwright, expect, urlsplit
from overview import uid


def scenario(browser, width):
    p=browser.new_page(viewport=dict(width=width,height=850),service_workers='block')
    p.set_default_timeout(5000)
    p.clock.set_fixed_time('2030-01-15T08:00:00Z')
    errors=[]
    p.on('pageerror',lambda e:errors.append(str(e)))
    p.add_init_script("window.bad=[];document.addEventListener('securitypolicyviolation',e=>bad.push(e.violatedDirective))")
    time=lambda h:'2030-01-15T'+h+':00Z'
    slots=[dict(SLOT,id=uid(i),starts_at=time(a),ends_at=time(b),allowed_activities=['<test> '+('Výlet '*24)]) for i,(a,b) in enumerate([('10:00','12:00'),('10:15','11:30'),('10:15','10:30'),('10:30','11:00')],1)]
    slots.append(dict(SLOT,id=uid(5),starts_at=time('22:30'),ends_at='2030-01-16T01:00Z'))
    slots.append(dict(SLOT,id=uid(6),starts_at=time('15:00'),ends_at=time('16:00'),booked=True,activities=['Kino'],location='Braník'))
    body=dict(activities=['Film'],place='Braník',ideas=[])
    original=dict(kind='offer',id=uid(11),start=time('12:00'),end=time('13:00'),body=body)
    proposal=dict(id=uid(10),state='pending',mine=True,start=time('12:30'),end=time('14:00'),body=body,sources=[dict(original=original)])
    removed=dict(id=uid(7),state='cancelled',mine=True,ack=True,body=dict(body,start=time('17:00'),end=time('18:00')))
    alternative=dict(id=uid(12),state='pending',mine=True,windows=[dict(start=time('15:00'),end=time('16:00'))],body=body,sources=[dict(original,kind='booking',id=uid(6),start=time('15:00'),end=time('16:00'))])
    change=dict(id=uid(6),state='pending',mine=False,owner=False,
                body=dict(body,start=time('15:00'),end=time('16:00')),
                proposal=dict(body,start='2030-01-17T15:00Z',end='2030-01-17T16:00Z'))
    replies={'jr_booking_merges':[],'calendar-login':dict(access_token='fake',expires_in=3600),'jr_my_role':'daniel','jr_theme':'light',
        'jr_notifications':dict(unread=0),'jr_offer_merges':[proposal],'jr_alternatives':[alternative],'jr_series_collisions':[],
        'jr_calendar_v3':dict(quarter=True,slots=slots,bookings=[removed,change],catalog=dict(version=1,items=[],defaults=[]),agenda=[],attachments=[],alternatives=True,rights=dict(flags=[True]*4))}
    def route(r):
        path=urlsplit(r.request.url).path[1:]
        if r.request.url.startswith(SITE):
            return r.fulfill(path=ROOT/(path or 'index.html'))
        name=path.split('/')[-1]
        if name not in replies:
            errors.append(name)
            return r.abort()
        return r.fulfill(json=replies[name])
    p.route('**/*',route)
    p.goto(SITE)
    p.fill('#person','daniel')
    p.click('#submit')
    p.fill('#pin','12345678')
    p.click('#submit')
    loc=p.locator
    expect(loc('#timeline button[data-state]')).to_have_count(10)
    expect(loc('#timeline test')).to_have_count(0)
    expect(loc('#timeline')).to_contain_text('<test>')
    p.evaluate('document.fonts.ready')
    for theme in ['light','nature','dark']:
        p.evaluate('t=>document.body.dataset.theme=t',theme)
        assert p.evaluate('document.documentElement.scrollWidth<=innerWidth')
        assert loc('#timeline button[data-state]').evaluate_all("""buttons=>buttons.every((b,i)=>{
          const a=b.getBoundingClientRect();
          return a.width>=96 && a.height>=44 && b.scrollWidth<=b.clientWidth+1 &&
            buttons.slice(i+1).every(other=>{
             const r=other.getBoundingClientRect();
             return a.right<=r.left||a.left>=r.right||a.bottom<=r.top||a.top>=r.bottom
            })
        })""")
    p.wait_for_timeout(350)
    loc('.time-grid').first.screenshot(path=f'/tmp/c15-{width}.png')
    b=loc('[data-entry="'+uid(3)+'"]')
    b.focus()
    p.keyboard.press('Enter')
    expect(loc('[data-slot="'+uid(3)+'"]')).to_be_focused()
    loc('.return-time').click()
    expect(b).to_be_focused()
    loc('[data-state=cancelled]').click()
    expect(loc('.cancel-history details')).to_have_attribute('open','')
    for state in ['suspended','offer_merge','replacement']:
        loc('#timeline [data-state='+state+']').click()
        expect(loc('dialog.collision')).to_be_visible()
        loc('dialog.collision').get_by_text('Zavřít').click()
    p.click('#quarterly')
    expect(loc('#quarterly')).to_have_attribute('aria-pressed','true')
    p.click('[data-day="2030-01-16"]')
    expect(loc('#timeline button[data-state]')).to_have_count(1)
    expect(loc('#timeline button[data-state]')).to_contain_text('← 00:00–02:00')
    expect(loc('#timeline button[data-state]')).to_have_attribute('data-entry',uid(5))
    if width<=1250:
        p.click('#backToGrid')
    expect(loc('[data-day="2030-01-16"]')).to_be_focused()
    p.click('[data-day="2030-01-17"]')
    loc('#timeline [data-state=change]').click()
    expect(loc('[data-day="2030-01-15"]')).to_have_attribute('aria-pressed','true')
    loc('.return-time').click()
    expect(loc('#timeline [data-state=change]')).to_be_focused()
    expect(loc('[data-day="2030-01-17"]')).to_have_attribute('aria-pressed','true')
    expect(loc('#quarterly')).to_have_attribute('aria-pressed','true')
    assert not errors,errors
    assert not p.evaluate('bad')
    p.close()
    print('PASS',width,flush=True)


if __name__=='__main__':
    with sync_playwright() as pw:
        browser=pw.chromium.launch(executable_path=shutil.which('chromium'))
        for width in [320,390,1366]:
            scenario(browser,width)
        browser.close()
