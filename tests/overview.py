"""No requests leave Chromium. Synthetic browser data and stubbed writes."""
import re
from pathlib import Path
from shutil import which
from uuid import UUID
from playwright.sync_api import sync_playwright, expect

ROOT = Path(__file__).resolve().parents[1]
SITE = 'https://calendar.invalid/'
HTML = (ROOT / 'index.html').read_text().split('<script type="module"')[0]


def intercept(route):
    url = route.request.url
    if url == SITE:
        return route.fulfill(content_type='text/html', body=HTML)
    if url.startswith(SITE + 'src/'):
        return route.fulfill(path=ROOT / 'src' / url.split('/')[-1])
    route.abort()


def uid(i):
    return str(UUID(int=i))


def mock(p):
    groups = [dict(id=uid(11), name='Kultura'), dict(id=uid(12), name='Výpravy')]
    lists = [dict(id=uid(21+i), group_id=g['id'], group_name=g['name'], name=name)
             for i, (g, name) in enumerate([(groups[0],'Kino'),(groups[0],'Knihy'),(groups[1],'Venku')])]
    types = [dict(kind='general',name='Obecný'),dict(kind='film',name='Film')]
    items = []
    for i in range(483):
        l = lists[(i//6)%3]
        items.append(dict(id=uid(1000+i), list_id=l['id'], list_name=l['name'], group_id=l['group_id'],
            group_name=l['group_name'], profile=dict(kind='film' if i//18%3==1 else 'general',
            usage='once',version=1,values={}), title=('Čaj u řeky' if i in (0,7,482) else 'Výlet')+str(i),
            state=['open','scheduled','done','missed','declined','archived'][i%6],
            daniel='yes' if i%2==0 else 'pending',gabriela='no' if i%3==0 else 'pending'))
    if p['p_include_private']:
        groups.append(dict(id=uid(30),name='secret0',private=True))
        lists.append(dict(id=uid(40),group_id=uid(30),group_name='secret0',name='secret0',private=True))
        types.append(dict(kind='secret0',name='secret0',private=True))
        items.insert(0,dict(id=uid(50),list_id=uid(40),list_name='secret0',group_id=uid(30),
            group_name='secret0',title='secret0',private=True,profile=dict(kind='secret0',version=1,usage='once',values={})))
    scope = p['p_scope']
    rows = dict(groups=groups,lists=lists,templates=types,items=items)[scope]
    matches = []
    for row in rows:
        row.setdefault('private',False)
        row.update(rev=1)
        if scope=='templates':
            row.update(fields=[],version=1,builtin=True)
        if any((row['profile']['kind'] if k=='kind' and scope=='items' else row.get(k))!=v
               for k,v in p['p_filters'].items()):
            continue
        if p['p_id'] and row.get('id')!=p['p_id']:
            continue
        if p['p_query'] and not row['title'].startswith(p['p_query'].replace('caj u reky','Čaj u řeky')):
            continue
        matches.append(row)
    start=p['p_offset']
    return dict(count=len(matches),rows=matches[start:start+40])


def check(browser, read, width):
    page=browser.new_page(viewport=dict(width=width,height=820),service_workers='block')
    page.set_default_timeout(4000)
    errors=[]
    page.on('pageerror',lambda e: errors.append(str(e)))
    page.route('**/*',intercept)
    page.expose_function('readOverview',read)
    page.add_init_script("""window.violations=[];
      document.addEventListener('securitypolicyviolation',e=>violations.push(e.violatedDirective))""")
    page.goto(SITE)
    page.evaluate("""async () => {
        document.body.classList.remove('checking');
        const {createPlans}=await import('./src/plans.js');
        const {showPage}=await import('./src/ui.js');
        window.writes=[];
        window.plans=createPlans({current:{},role:'Daniel',rpc: async(name,p)=>{
            if (name==='idea') {writes.push(p);if (window.unknown) throw Error();return {}}
            if (name!=='browser_v2') throw Error(name);
            const result=await readOverview(p);
            if (window.slow && p.p_scope==='items' && p.p_include_private)
                await new Promise(resolve=>window.release=resolve);
            return result;
        }});
        showPage('showCal');
        plans.update({browser:true});
        window.go=showPage;
        plans.showPlans(true);
    }""")
    loc=page.locator
    count=loc('.ib-page small')
    cards=loc('.ib-card')
    group=loc('[name=groups]')
    listing=loc('[name=lists]')
    secret=loc('.ib-private input')
    search=loc('.ib-tools input')
    expect(count).to_have_text('1–40 z 483')
    expect(loc('.ib-scope h2')).to_have_text('Vše')
    expect(cards.first).to_contain_text('Kultura / Kino')
    assert 'secret0' not in loc('#board').text_content()
    loc('[data-do=next]').first.click()
    expect(count).to_have_text('41–80 z 483')
    search.fill('caj u reky')
    expect(count).to_have_text('1–3 z 3')
    expect(cards.last).to_contain_text('Výpravy / Venku')
    assert page.evaluate('document.documentElement.scrollWidth <= innerWidth')
    group.select_option(uid(11))
    expect(count).to_have_text('1–2 z 2')
    listing.select_option(uid(21))
    expect(count).to_have_text('1–1 z 1')
    group.select_option(uid(12))
    expect(listing).to_have_value('')
    expect(cards.first).to_contain_text('Výpravy / Venku')
    search.fill('')
    group.select_option('')
    loc('.ib-toggle').click()
    for key,value in [('kind','film'),('state','open'),('daniel','yes'),('gabriela','no')]:
        loc('.ib-filters [name='+key+']').select_option(value)
    expect(count).to_have_text('1–27 z 27')
    secret.click()
    expect(count).to_have_text('1–40 z 484')
    expect(cards.first).to_contain_text('Jen pro mě')
    expect(cards.first).to_contain_text('secret0')
    assert 'secret1' not in loc('#board').text_content()
    page.evaluate("dispatchEvent(new PageTransitionEvent('pagehide',{persisted:true}))")
    assert 'secret0' not in loc('#board').text_content()
    page.evaluate("dispatchEvent(new PageTransitionEvent('pageshow',{persisted:true}))")
    expect(count).to_have_text('1–40 z 483')
    expect(secret).not_to_be_checked()
    secret.click()
    expect(count).to_have_text('1–40 z 484')
    page.evaluate("go('showTasks')")
    assert 'secret0' not in loc('#board').text_content()
    page.evaluate('plans.showPlans(true)')
    expect(count).to_have_text('1–40 z 483')
    expect(secret).not_to_be_checked()
    page.evaluate('window.slow=true')
    secret.click()
    expect(secret).to_be_checked()
    for _ in range(60):
        if page.evaluate('!!window.release'):
            break
        page.wait_for_timeout(30)
    secret.click()
    expect(count).to_have_text('1–40 z 483')
    page.evaluate('window.release()')
    page.wait_for_timeout(80)
    assert 'secret0' not in loc('#board').text_content()
    expect(cards.first).to_contain_text('Kultura / Kino')
    cards.first.click()
    expect(loc('.ib-copy')).to_contain_text('Čaj u řeky')
    loc('[data-do=edit]').click()
    expect(loc('dialog.workflow input[name=title]')).to_have_value(re.compile('Čaj u řeky'))
    page.keyboard.press('Escape')
    loc('[data-do=add]').click()
    loc('dialog select[name=target]').select_option(uid(21))
    loc('dialog [type=submit]').click()
    loc('dialog.workflow input[name=title]').fill('Nový film')
    loc('dialog.workflow select[name=kind]').select_option('film@1')
    if width<=760:
        for i in range(3):
            loc('dialog.workflow').get_by_text('Další',exact=True).click()
    expect(loc('.wf-review')).to_contain_text('Nový film')
    assert page.evaluate('writes.length')==0
    loc('dialog.workflow').get_by_text('Uložit nápad',exact=True).click()
    expect(loc('dialog.workflow')).to_have_count(0)
    expect(count).to_have_text('1–40 z 483')
    assert page.evaluate('writes.length')==1
    data=page.evaluate('writes[0].p_data')
    assert data['parent']==uid(21) and data['title']=='Nový film' and data['kind']=='film'
    page.evaluate('window.unknown=true')
    listing.select_option(uid(21))
    loc('[data-do=add]').click()
    loc('dialog.workflow input[name=title]').fill('Nejistý výsledek')
    if width<=760:
        for i in range(3):
            loc('dialog.workflow').get_by_text('Další',exact=True).click()
    send=loc('dialog.workflow').get_by_text('Uložit nápad',exact=True)
    send.click()
    expect(loc('dialog.workflow')).to_contain_text('Výsledek není známý')
    expect(send).to_be_hidden()
    assert page.evaluate('writes.length')==2
    assert not errors and not page.evaluate('violations'),errors
    page.close()
    print('PASS',width)


if __name__=='__main__':
    with sync_playwright() as pw:
        browser=pw.chromium.launch(executable_path=which('chromium'))
        for width in [320,390,1366]:
            check(browser,mock,width)
        browser.close()
