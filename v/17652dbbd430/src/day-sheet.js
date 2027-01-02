import { $, safe } from './ui.js';
import { mark } from './marks.js';
import { attachSheet } from './sheet.js';

export function daySheet(reset, busy) {
  const panel = $('daySheet'), box = $('detail'), rows = $('dayList');
  const notice = $('syncNotice');
  const anchor = document.createComment('syncNotice');
  notice.before(anchor);
  const fit = attachSheet(panel, null, { persistent:true });
  let origin, last, dirty = false, previous, offset = 0;
  function open() {
    if (panel.open) return;
    origin = [scrollX, scrollY];
    panel.append(notice);
    fit();
    panel.showModal();
    $('dayTitle').focus({preventScroll:true});
  }
  function stage(mode, target) {
    panel.dataset.mode = mode;
    $('dayBack').hidden = mode === 'list';
    box.querySelector('.daySelected')?.classList.remove('daySelected');
    if (target) target.classList.add('daySelected');
    panel.scrollTop = 0;
    if (panel.open) $('dayTitle').focus({preventScroll:true});
  }
  function item(target) {
    open();
    stage('item',target);
    target.tabIndex = -1;
    target.focus({preventScroll:true});
  }
  function leave() {
    if (busy() || box.querySelector('[inert]:not([data-uncertain])')) return false;
    return !(dirty || box.querySelector('#book[data-uncertain]')) ||
      confirm('Opustit rozpracovanou úpravu? Neuložené změny se ztratí.');
  }
  function close(force=false) {
    if (!panel.open || (!force && !leave())) return;
    panel.close();
    anchor.after(notice);
    if (!force) {
      if ($('timeline')) reset();
      $('grid').querySelector('[aria-pressed=true]')?.focus({preventScroll:true});
      if (origin) window.scrollTo(...origin);
    }
    origin = null;
  }
  function back() {
    if (busy()) return;
    if(panel.dataset.mode==='booking' && $('book')?.review && ($('book').inert||$('book').review.back()))return;
    if(panel.dataset.mode==='offer' && $('add')?.quick?.back())return;
    if (previous && !leave()) return;
    if (previous) { const go = previous; previous = null; return go(); }
    const edit = box.querySelector('.series-editor:not([hidden])');
    if (edit) return edit.querySelector('[data-series=close]')?.click();
    if (panel.dataset.mode === 'list') return close();
    if (!leave()) return;
    const pos = offset, idx = last;
    if (panel.dataset.mode === 'booking' && last != null) {
      reset();
      rows.querySelectorAll('[data-row]')[idx]?.click();
      return;
    }
    reset();
    panel.scrollTop = pos;
    rows.querySelectorAll('[data-row]')[idx]?.focus({preventScroll:true});
  }
  $('dayClose').onclick = () => close();
  $('dayBack').onclick = back;
  panel.oncancel = e => { e.preventDefault(); back(); };
  box.addEventListener('click', e => {
    if (e.target.closest('[data-series=close]')) setTimeout(() => {
      if (box.querySelector('.series-editor')?.hidden) dirty = false;
    }, 0);
  });
  box.addEventListener('input', () => { dirty = true; });
  box.addEventListener('change', () => { dirty = true; });
  function add() {
    open();
    stage('offer');
  }
  function render(title, canBook, future, expanded=false) {
    dirty = false;
    previous = last = null;
    offset = 0;
    $('dayTitle').textContent = title;
    $('dayStatus').textContent = '';
    rows.replaceChildren();
    stage('list');
    const buttons = [...box.querySelectorAll('#timeline button[data-entry]')];
    const action = (name, label, fn) => {
      const b = document.createElement('button');
      b.id = name;
      b.textContent = label;
      b.onclick = fn;
      return b;
    };
    const tools = document.createElement('div');
    tools.className = 'dayTools';
    if (buttons.length) {
      const axis = action('dayAxis','',()=>stage('axis'));
      axis.setAttribute('aria-label','Časová osa');
      axis.innerHTML = mark('pending');
      tools.append(axis);
    } else {
      const empty = document.createElement('p');
      empty.textContent = 'Zatím bez termínů';
      rows.append(empty);
    }
    buttons.forEach((source,i) => {
      const b = document.createElement('button');
      b.className = 'dayRow';
      b.dataset.row = i;
      if(source.dataset.dayItem)b.dataset.dayItem=source.dataset.dayItem;
      const state = source.dataset.state;
      const icon = {available:'pending', confirmed:'achieved', cancelled:'no', alternative:'alternative'}[state] || 'attention';
      const text = sel => safe(source.querySelector(sel)?.textContent);
      b.innerHTML = `<span class="dayIcon ${state}">${mark(icon)}</span><span><strong>${text('strong')}</strong> <small>${text('span')}</small><span>${text('small')}</span></span><b aria-hidden="true">›</b>`;
      b.onclick = () => {
        last = i;
        offset = panel.scrollTop;
        source.click();
      };
      rows.append(b);
    });
    if (box.querySelector('.series-bar button:not([data-series=new])') || $('reviewCollisions')) {
      const more = action('dayMore','•••',()=>stage('tools'));
      more.setAttribute('aria-label','Série a návrhy');
      tools.append(more);
    }
    if (future) {
      const plus = action('dayAdd','＋ Přidat',()=>{
        if (!expanded && $('add') && !box.querySelector('[data-series=new]')) return add();
        stage('choose');
      });
      plus.className = 'primary';
      tools.append(plus);
    }
    rows.append(tools);
    const choice = document.createElement('div');
    choice.id = 'dayChoice';
    if ($('add')) choice.append(action('newOffer','Nabídnout čas',add));
    if (canBook) for (const b of box.querySelectorAll('article:has([data-id])')) {
      if (b.querySelector('[data-slot-action=reserve]')) {
        const pick = document.createElement('button');
        pick.textContent = 'Rezervovat · ' + b.querySelector('strong').textContent;
        pick.onclick = () => item(b);
        choice.append(pick);
      }
    }
    if (!expanded && !choice.childElementCount && !$('add')) {
      choice.textContent = 'Na tento den není žádný dostupný čas k rezervaci.';
      if (!$('permissions').hidden) choice.append(action('dayRights','Oprávnění kalendáře',()=>{
        close();
        if (!panel.open) $('permissions').click();
      }));
    }
    box.append(choice);
  }
  return { open, item, render, add, close, stage,
    onReturn(fn) { previous = fn; },
    booking() { open(); stage('booking'); },
    restored() { dirty = true; },
  };
}
