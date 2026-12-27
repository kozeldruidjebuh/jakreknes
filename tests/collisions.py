"""Collision review in Chromium. Synthetic data, all network requests intercepted."""
from overview import SITE, intercept, uid, sync_playwright, which, expect


def client(browser, width, rpc, day=1, end='21:00'):
    page = browser.new_page(viewport=dict(width=width, height=800))
    page.set_default_timeout(3000)
    page.route('**/*', intercept)
    page.goto(SITE)
    page.expose_function('callServer', rpc)
    page.evaluate("""async ([ids, date, end])=>{
      const {collisionFlow}=await import('./src/collisions.js');
      const auth={current:{},rpc:async (name,args)=>{
        const value=await callServer(name,args);
        if(value.error)throw value.error;
        return value;
      }};
      const items=ids.map((id,i)=>({id,label:['Film','Kino'][i],active:true}));
      window.flow=collisionFlow(auth,()=>items,()=>{},()=>{});
      flow.begin({date,endDate:date,start:'19:00',end},ids,[],()=>{});
    }""", [[uid(5),uid(6)],f'2090-02-{day:02d}',end])
    return page


def choose(page, text):
    page.get_by_role('button', name=text).first.click()


def fill(page, series=False):
    for box in page.locator('.collision fieldset').all():
        box.get_by_text('Čas výskytu' if series else 'Čas nové nabídky').click()
        box.get_by_label('Kino').check()
        box.locator('select').select_option('Braník')


def test(browser, width):
    writes = []
    def rpc(name, data):
        if name == 'collision_preview':
            return dict(windows=data['p_windows'], pending=[], sources=[
                dict(kind='booking', id=uid(i), rev=dict(change=1), hits=[1], state='confirmed',
                     start=f'2090-02-01T{h}:00Z',end=f'2090-02-01T{h+1}:00Z',
                     body=dict(activities=['Film']),ideas=[]) for i,h in [(31,18),(32,19)]])
        assert name=='alternative'
        writes.append(data)
        if len(writes)==1:
            return dict(error=dict(status=503))
        return dict(error=dict(status=400,reason='Náhled se změnil.'))
    p=client(browser,width,rpc)
    choose(p,'Navrhnout alternativu')
    choose(p,'Zkontrolovat návrh')
    expect(p.locator('.collision [role=alert]')).to_contain_text('Zvol začátek')
    fill(p)
    choose(p,'Zkontrolovat návrh')
    expect(p.locator('.collision article').filter(has_text='Zruší se')).to_have_count(2)
    assert p.locator('.collision').evaluate('d=>d.scrollWidth<=d.clientWidth')
    assert not writes
    choose(p,'Odeslat ke schválení')
    choose(p,'Ověřit stejný požadavek')
    expect(p.locator('.collision')).to_contain_text('Náhled se změnil.')
    assert writes[0]==writes[1]
    assert writes[0]['p_data']['replace']==[dict(kind='booking',id=uid(i)) for i in [31,32]]
    choose(p,'Načíst znovu')
    expect(p.locator('.collision')).to_contain_text('Překryv termínů')
    assert len(writes)==2
    p.close()
    print('PASS alternatives and stale retry',width)


if __name__=='__main__':
    with sync_playwright() as pw:
        browser=pw.chromium.launch(executable_path=which('chromium'))
        for width in [320,390,1366]:
            test(browser,width)
        browser.close()
