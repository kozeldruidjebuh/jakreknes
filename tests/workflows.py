"""Offline responsive editor with two browser contexts and a shared test RPC."""
from pathlib import Path
from shutil import which
from uuid import uuid4
from playwright.sync_api import sync_playwright, expect

ROOT = Path(__file__).resolve().parents[1]
SITE = 'https://calendar.invalid/'
HTML = (ROOT / 'index.html').read_text().split('<header>')[0] + '<body>'


def intercept(route):
    url = route.request.url
    if url == SITE:
        return route.fulfill(content_type='text/html', body=HTML)
    if url.startswith(SITE + 'src/'):
        return route.fulfill(path=ROOT / 'src' / url.split('/')[-1])
    route.abort()


class Server:
    row = None

    def rpc(self, action, data):
        if action == 'list':
            return {'items': [] if not self.row else [self.row]}
        if action == 'get':
            return self.row
        if action == 'save':
            if data['expected'] != (self.row or {}).get('rev', 0):
                return {'status': 'conflict'}
            self.row = dict(status='ok', id=data['id'], kind=data['kind'], body=data['body'],
                            rev=data['expected']+1, submission_id=str(uuid4()), issues=[],
                            updated_at='2030-01-01T10:00:00.123456Z')
            return self.row
        assert action == 'complete' and self.row['submission_id'] == data['submission_id']
        self.row = None
        return dict(status='completed', id=data['id'], rev=data['expected'])


def setup(browser, width, rpc):
    page = browser.new_page(viewport={'width': width, 'height': 700})
    page.set_default_timeout(4000)
    page.route('**/*', intercept)
    page.expose_function('mock', rpc)
    page.add_init_script("""window.violations = [];
        document.addEventListener('securitypolicyviolation', e => violations.push(e.violatedDirective))""")
    page.goto(SITE)
    page.evaluate("""async () => {
      const { createWorkflows, clearWorkflows } = await import('./src/workflows.js');
      window.clearAll = clearWorkflows;
      window.sent = [];
      window.secret = true;
      window.failClose = true;
      const auth = { current: {}, rpc: async (name,{p_action,p_data}) => {
        if (name !== 'drafts') throw Error();
        if (p_action === 'complete' && failClose) { window.failClose=false; throw Error(); }
        return mock(p_action,p_data);
      }};
      const offer = { title:'Nabídka', steps:['Program','Místo'], mount({panels,body,nested,changed}) {
        panels[0].innerHTML='<input required name="title"><button type="button">Přidat nápad</button>';
        panels[1].innerHTML='<input name="place">';
        const title=panels[0].querySelector('input'), place=panels[1].querySelector('input');
        title.value=body?.fields.title ?? '';
        place.value=body?.fields.place ?? '';
        panels[0].querySelector('button').onclick=async () => {
          const value=await nested('idea');
          if (value) {title.value=value;changed()}
        };
        return {
          read:()=>({fields:{title:title.value,place:place.value},showSecrets:true}),
          summary:()=>title.value+' '+place.value,
          submit:async data=>{sent.push(data);
            if (window.loseResponse) {window.loseResponse=false;throw Error()}
            return {confirmed:true}}
        };
      }};
      const idea={title:'Nápad',steps:['Název'],mount({panels}){
        panels[0].innerHTML='<input name="name">';
        const name=panels[0].firstChild;
        return {read:()=>({fields:{name:name.value}}),summary:()=>name.value,
          submit:async()=>({confirmed:true,value:name.value})};
      }};
      window.flow=createWorkflows(auth,{offer,idea},()=>window.secret=false);
    }""")
    return page


def click(page, label):
    page.get_by_role('button', name=label, exact=True).last.click()


def check(browser, rpc):
    a = setup(browser, 320, rpc)
    b = setup(browser, 1366, rpc)
    a.evaluate("() => {flow.start('offer')}")
    click(a, 'Další')
    expect(a.locator('[name=title]')).to_be_focused()
    a.fill('[name=title]', 'Původní')
    click(a, 'Přidat nápad')
    a.keyboard.press('Escape')
    expect(a.locator('[name=title]')).to_have_value('Původní')
    click(a, 'Přidat nápad')
    a.fill('[name=name]', 'Čaj u řeky')
    click(a, 'Další')
    click(a, 'Odeslat')
    expect(a.locator('[name=title]')).to_have_value('Čaj u řeky')
    click(a, 'Další')
    a.fill('[name=place]', 'Zahrada')
    a.set_viewport_size(dict(width=1024, height=700))
    expect(a.locator('.wf-review')).to_contain_text('Čaj u řeky Zahrada')
    a.set_viewport_size(dict(width=320, height=700))
    expect(a.locator('[name=place]')).to_be_visible()
    click(a, 'Zpět')
    click(a, 'Další')
    expect(a.locator('[name=place]')).to_have_value('Zahrada')
    click(a, 'Uložit koncept')
    expect(a.locator('[role=status]')).to_contain_text('verze 1')
    b.evaluate("() => {flow.browse()}")
    b.locator('.wf-list button').click()
    expect(b.locator('[name=title]')).to_have_value('Čaj u řeky')
    assert not b.evaluate('secret')
    assert a.evaluate('sent') == b.evaluate('sent') == []
    b.fill('[name=place]', 'Park')
    click(b, 'Uložit koncept')
    expect(b.locator('[role=status]')).to_contain_text('verze 2')
    a.fill('[name=place]', 'Les')
    click(a, 'Uložit koncept')
    expect(a.locator('dialog > [role=alert]')).to_contain_text('novější')
    expect(a.locator('[name=place]')).to_have_value('Les')
    assert a.evaluate('document.documentElement.scrollWidth <= innerWidth')
    a.evaluate('clearAll()')
    expect(a.locator('dialog')).to_have_count(0)
    click(b, 'Odeslat')
    expect(b.locator('dialog > [role=alert]')).to_contain_text('Odesláno')
    click(b, 'Dokončit koncept')
    expect(b.locator('dialog')).to_have_count(0)
    assert len(b.evaluate('sent')) == 1
    assert a.evaluate('violations') == b.evaluate('violations') == []
    a.close()
    b.close()
    print('PASS workflow, resize, nested editor, two sessions, conflict, completion retry, CSP')


def stale_and_retry(browser):
    server = Server()
    page = setup(browser, 1024, server.rpc)
    page.evaluate("() => {flow.start('offer')}")
    page.fill('[name=title]', 'Čaj')
    click(page, 'Uložit koncept')
    expect(page.locator('[role=status]')).to_contain_text('verze 1')
    click(page, 'Zavřít')
    server.row['issues'] = [dict(code='check_reference', index=0)]
    page.evaluate("() => {flow.browse()}")
    page.locator('.wf-list button').click()
    expect(page.locator('.wf-fields [role=alert]')).to_contain_text('Zkontroluj výběr')
    click(page, 'Odeslat')
    expect(page.locator('.wf-fields [role=alert]')).to_contain_text('Zkontroluj výběr')
    assert page.evaluate('sent') == []
    server.row['issues'] = []
    page.evaluate("() => {window.loseResponse=true;window.failClose=false}")
    click(page, 'Odeslat')
    expect(page.locator('[name=title]')).to_be_disabled()
    click(page, 'Ověřit odeslání')
    expect(page.locator('dialog')).to_have_count(0)
    sent = page.evaluate('sent')
    assert len(sent)==2 and sent[0]==sent[1]
    page.close()
    print('PASS stale reference and immutable retry')


if __name__ == '__main__':
    with sync_playwright() as pw:
        browser = pw.chromium.launch(executable_path=which('chromium'))
        check(browser, Server().rpc)
        stale_and_retry(browser)
        browser.close()
