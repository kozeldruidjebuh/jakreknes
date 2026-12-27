"""Calendar with synthetic accounts and no external network."""
from regression import ROOT, SITE, SLOT, shutil, sync_playwright, expect, urlsplit
from overview import uid


def scenario(browser, width, cancel=False):
    errors, writes = [], []
    def new_page():
        page = browser.new_page(viewport=dict(width=width, height=850), service_workers='block')
        page.set_default_timeout(10000)
        page.clock.set_fixed_time('2030-01-15T08:00:00Z')
        page.on('dialog', lambda d: d.accept())
        page.on('pageerror', lambda e: errors.append(str(e)))
        page.route('**/*',route)
        return page
    catalog = dict(version=1, revision=0, defaults=['1'], items=[
        dict(id=str(i), label=name, active=True, custom=False)
        for i, name in enumerate(['Kino', 'Film'])])
    fields = [dict(key=k, type='url', label=v) for k,v in [('csfd','ČSFD'),('link','Odkaz')]]
    templates = [dict(kind='film', name='Film', version=1, fields=fields, private=False),
                 dict(kind='custom', name='Výlet', version=3, fields=[], private=False)]
    old = dict(id=uid(6), rev=2, content_rev=3, list_id=uid(4), list_name='Kino', group_name='Kultura',
               group_id=uid(3), state='open', title='První film', private=False,
               profile=dict(kind='film', version=1, values={}, usage='once'),
               daniel='yes', gabriela='pending')
    tables = dict(groups=[dict(id=uid(3), name='Kultura', private=False)],
                  lists=[dict(id=uid(4), name='Kino', rev=2, private=False,
                              group_id=uid(3), group_name='Kultura')],
                  items=[old], templates=templates)
    snapshot = dict(rights=dict(flags=[True,True,True,True]), catalog=catalog,
                    slots=[], agenda=[], attachments=[], alternatives=True)
    role = 'daniel'

    def route(r):
        path = urlsplit(r.request.url).path[1:]
        if r.request.url.startswith(SITE):
            return r.fulfill(path=ROOT/(path or 'index.html'))
        name = path.split('/')[-1]
        data = r.request.post_data_json
        if name in ('jr_offer_merges','jr_alternatives','jr_series_collisions'):
            return r.fulfill(json=[])
        if name == 'jr_browser_v2':
            assert not data['p_include_private']
            rows = tables[data['p_scope']]
            return r.fulfill(json=dict(rows=rows, count=len(rows)))
        if cancel and name == 'jr_collision_preview':
            windows = data['p_windows']
            source = dict(**windows[0], kind='offer', id=uid(44), author='gabriela',
                          state='open', hits=[1], body=dict(activities=['Film']),
                          ideas=[dict(id=uid(45),version=4,title='Třetí film')])
            return r.fulfill(json=dict(windows=windows,sources=[source],pending=[]))
        if name in ('jr_idea','jr_catalog_ideas_slot','jr_catalog_slot','jr_accept_slot'):
            writes.append((name,data))
            return r.fulfill(json=dict(id=uid(7),rev=1,content_rev=1))
        replies = {'jr_collision_preview':dict(sources=[], pending=[]),'calendar-login':dict(access_token='fake',expires_in=3600),
                   'jr_my_role':role, 'jr_theme':'light','jr_calendar_v3':snapshot,
                   'jr_notifications':dict(unread=0)}
        if name not in replies:
            errors.append(name)
            return r.abort()
        return r.fulfill(json=replies[name])

    page = new_page()
    loc = page.locator
    def login():
        page.goto(SITE)
        page.fill('#person',role)
        page.click('#submit')
        page.fill('#pin','12345678')
        page.click('#submit')
    login()
    page.select_option('#add [name=Od]','18:15')
    page.check('#offerChoices [value="0"]')
    page.click('#add [data-pick]')
    loc('.ib-card').first.click()
    page.click('[data-do=pick]')
    page.click('#add [data-create]')
    page.select_option('dialog [name=target]',uid(4))
    page.click('dialog [type=submit]')
    expect(loc('.workflow [name=kind] option[value="custom@3"]')).to_have_count(1)
    page.fill('.workflow [name=title]','Druhý film')
    def advance():
        if width <= 760:
            loc('.workflow').get_by_text('Další',exact=True).click()
    advance()
    page.fill('.workflow [name=v0]','https://csfd.cz/film')
    page.fill('.workflow [name=v1]','https://example.org/info')
    advance()
    advance()
    loc('.workflow').get_by_text('Uložit nápad',exact=True).click()
    expect(loc('[data-offer-ideas] p')).to_have_count(2)
    expect(loc('#add [name=Od]')).to_have_value('18:15')
    expect(loc('#offerChoices [value="0"]')).to_be_checked()
    assert len(writes)==1 and writes[0][0]=='jr_idea'
    created = writes[0][1]['p_data']
    assert created['parent']==uid(4) and created['private'] is False
    assert created['values']==dict(csfd='https://csfd.cz/film',link='https://example.org/info')
    assert page.evaluate('document.documentElement.scrollWidth <= innerWidth')
    if cancel:
        page.click('#add .primary')
        dialog = loc('.collision')
        dialog.get_by_text('Sloučit nabídky',exact=True).click()
        dialog.locator('input[type=checkbox]').first.check()
        dialog.get_by_text('Čas nové nabídky').click()
        dialog.get_by_label('Kino').check()
        dialog.get_by_label('Druhý film · verze 1').check()
        dialog.get_by_label('Třetí film · verze 4').check()
        dialog.locator('select').select_option('Braník')
        dialog.get_by_text('Zkontrolovat návrh').click()
        result = dialog.locator('article').filter(has_text='Navrženo')
        expect(result).to_contain_text('Druhý film')
        expect(result).to_contain_text('Třetí film')
        expect(result).not_to_contain_text('První film')
        dialog.get_by_text('Zavřít').click()
        assert len(writes)==1
        loc('[data-offer-ideas] button').last.click()
        expect(loc('[data-offer-ideas] p')).to_have_count(1)
        page.click('#showPlans')
        expect(loc('#board')).to_be_visible()
        assert len(writes)==1
    else:
        page.click('#add .primary')
        expect(loc('[data-offer-ideas] p')).to_have_count(0)
        assert writes[1][0]=='jr_catalog_ideas_slot'
        offer = writes[1][1]
        assert offer['p_ideas']==[dict(id=uid(6),rev=2),dict(id=uid(7),rev=1)]
        assert set(offer['p_ids'])=={'0','1'}
        role = 'gabriela'
        snapshot.update(slots=[dict(SLOT, own=False, author='daniel', offer_version=uid(20),
                                    starts_at=offer['p_start'],ends_at=offer['p_end'])],
                        attachments=[dict(old,slot_id='slot',idea_id=i['id'],id=uid(10+j),
                                          title=title,selectable=True,interested=False)
                                     for j,(i,title) in enumerate(zip(offer['p_ideas'],['První film','Druhý film']))])
        page.close()
        page = new_page()
        loc = page.locator
        login()
        page.click('[data-id=slot]')
        page.click('#book label:has([name=activity])')
        loc('#book label:has([name=place])').first.click()
        page.click('label:has([name=decision-0][value=skip])')
        skip_all = width == 1366
        answer = 'skip' if skip_all else 'include'
        page.click(f'label:has([name=decision-1][value={answer}])')
        with page.expect_response('**/jr_accept_slot'):
            page.click('#book [type=submit]')
        assert writes[2][1]['p_selected']==([] if skip_all else [uid(11)])
        assert writes[2][1]['p_skipped']==([uid(10),uid(11)] if skip_all else [uid(10)])
        assert writes[2][1]['p_version']==uid(20)
    assert not errors,errors
    page.close()
    print('PASS',width,cancel,flush=True)


if __name__=='__main__':
    with sync_playwright() as pw:
        browser=pw.chromium.launch(executable_path=shutil.which('chromium'))
        scenario(browser,320,True)
        scenario(browser,390)
        scenario(browser,1366)
        browser.close()
