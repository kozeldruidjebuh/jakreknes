"""Offline picker checks under the application's CSP."""
from pathlib import Path
from shutil import which
from playwright.sync_api import sync_playwright, expect

ROOT = Path(__file__).resolve().parents[1]
SITE = 'https://calendar.invalid/'
HTML = (ROOT / 'index.html').read_text().split('<header>')[0] + '<body><form></form>'


def intercept(route):
    url = route.request.url
    if url == SITE:
        return route.fulfill(content_type='text/html', body=HTML)
    if url.startswith(SITE + 'src/'):
        return route.fulfill(path=ROOT / 'src' / url.split('/')[-1])
    route.abort()


def check(browser, width):
    page = browser.new_page(viewport={'width': width, 'height': 640})
    page.set_default_timeout(4000)
    page.route('**/*', intercept)
    page.add_init_script("""window.violations = [];
        document.addEventListener('securitypolicyviolation', e => violations.push(e.violatedDirective))""")
    page.goto(SITE)
    page.evaluate("""async () => {
        const {setupIconPicker, iconField} = await import('./src/icon-picker.js');
        const {editor} = await import('./src/idea-fields.js');
        setupIconPicker();
        const form = document.querySelector('form');
        window.collect = editor(form, [{kind:'general', name:'Obecný', version:1, fields:[]}],
            {name:'Společné'}, null, null, draft => draft.icon);
        form.insertAdjacentHTML('afterend', '<form id="goal">'+iconField('map',true)+'</form>');
    }""")
    loc = page.locator
    trigger = loc('form:first-of-type [data-icon-picker]')
    for theme in ['light', 'nature', 'dark']:
        page.evaluate('t => document.body.dataset.theme = t', theme)
        trigger.press('Enter')
        expect(loc('.icon-choices button')).to_have_count(120)
        expect(loc('dialog select option')).to_have_count(11)
        expect(loc('.icon-choices use').last).to_be_visible()
        assert page.evaluate("""[...document.querySelectorAll('.icon-choices use')]
            .every(el => el.getBBox().width > 0)""")
        assert loc('dialog').evaluate('d => d.scrollWidth <= d.clientWidth && d.scrollHeight <= d.clientHeight')
        loc('dialog select').select_option(label='Vztahy a pohoda')
        loc('dialog input').fill('PUL SRDCE')
        expect(loc('.icon-choices button')).to_have_count(1)
        loc('dialog input').press('Tab')
        page.keyboard.press('Tab')
        expect(loc('[data-choice="heart-half"]')).to_be_focused()
        page.keyboard.press('Enter')
        expect(trigger).to_be_focused()
        assert page.evaluate('collect()') == 'heart-half'
    trigger.click()
    expect(loc('[data-choice="heart-half"]')).to_have_attribute('aria-pressed', 'true')
    loc('.icon-choices button').first.press('ArrowRight')
    expect(loc('[data-choice="heart-half"]')).to_be_focused()
    page.keyboard.press('End')
    expect(loc('.icon-choices button').last).to_be_focused()
    loc('dialog input').fill('xyzxyz')
    expect(loc('[role=status]')).to_contain_text('Žádná shoda')
    loc('[data-choice=""]').click()
    assert page.evaluate('collect()') is None
    loc('#goal button').click()
    expect(loc('[data-choice=""]')).to_have_count(0)
    expect(loc('[data-choice="map-trifold"]')).to_have_attribute('aria-pressed', 'true')
    page.keyboard.press('Escape')
    expect(loc('#goal button')).to_be_focused()
    assert loc('#goal input').input_value() == 'map'
    assert not page.evaluate('violations')
    page.close()
    print(width, 'OK')


if __name__ == '__main__':
    with sync_playwright() as pw:
        browser = pw.chromium.launch(executable_path=which('chromium'))
        for width in [320, 390, 1366]:
            check(browser, width)
        browser.close()
