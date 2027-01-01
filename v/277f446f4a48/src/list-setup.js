import { presets } from './list-presets.js';
import { iconSvg, iconLabel, iconField } from './icon-picker.js';
import { input, select, usages, saveButton } from './idea-fields.js';
import { safe } from './ui.js';

const custom = {id:'custom', name:'Vlastní seznam', icons:['lightbulb'], usage:'once', fields:[]};
export function choosePreset(body, choose) {
  const options = [...presets, custom];
  body.innerHTML = '<div class="ib-targets ib-presets">' + options.map(p =>
    `<button type="button" data-preset="${p.id}">${iconSvg(p.icons[0])}<span>${safe(p.name)}</span></button>`).join('') + '</div>';
  [...body.querySelectorAll('button')].forEach((b,i) => b.onclick = () => choose(options[i]));
}

export function setupForm(form, preset, list, def) {
  const setup = list?.setup;
  const source = preset || presets.find(p=>p.id===setup.preset) || custom;
  const fields = [...(def?.fields || source.fields)];
  const icons = new Set(setup?.icons || source.icons);
  const props = document.createElement('details');
  props.className = 'ib-properties';
  props.open = !fields.length;
  props.innerHTML = '<summary>Pole a ikony</summary><div class="ib-props"></div>' +
    '<button type="button" data-new-field>+ Pole</button>' +
    select('usage','Použití',usages,setup?.usage || source.usage) +
    '<strong>Doporučené ikony</strong><div class="ib-picks"></div>' + iconField();
  form.querySelector('[type=submit]').before(props);
  const box = props.querySelector('.ib-props');
  function add(f, checked) {
    const label=document.createElement('label');
    label.innerHTML=`<input type="checkbox" ${checked?'checked':''}>${safe(f.label)}`;
    box.append(label);
  }
  fields.forEach(f=>add(f,true));
  for (const f of source.fields) if (!fields.some(x=>x.key===f.key)) {
    fields.push(f);
    add(f,false);
  }
  props.querySelector('[data-new-field]').onclick=()=>{
    if (fields.length>=30) return;
    const field=document.createElement('fieldset');
    field.innerHTML=input('extra','Název pole','','maxlength="80" required')+
      select('format','Typ',{text:'Text',memo:'Poznámka',number:'Číslo',boolean:'Ano/ne',money:'Cena',url:'Odkaz'},'text')+
      '<button type="button">Odebrat</button>';
    field.querySelector('button').onclick=()=>field.remove();
    props.querySelector('[data-new-field]').before(field);
    field.querySelector('input').focus();
  };
  const picks=props.querySelector('.ib-picks');
  const extra=props.querySelector('.icon-field');
  const picker=extra.querySelector('button');
  function draw() {
    form.querySelector('.icon-field').dataset.suggest=[...icons].join(' ');
    picks.replaceChildren();
    for (const id of icons) {
      const b=document.createElement('button');
      b.type='button';
      b.innerHTML=iconSvg(id)+' ×';
      b.setAttribute('aria-label','Odebrat '+iconLabel(id));
      b.onclick=()=>{icons.delete(id); draw();};
      picks.append(b);
    }
    picker.textContent='+ Doporučit ikonu';
    picker.disabled=icons.size>=15;
  }
  extra.onchange=e=>{
    if(e.target.value) icons.add(e.target.value);
    e.target.value='';
    draw();
  };
  draw();
  return () => {
    const chosen=fields.filter((f,i)=>box.children[i].querySelector('input').checked);
    for(const el of props.querySelectorAll('fieldset')) {
      chosen.push({key:'f'+crypto.randomUUID().replaceAll('-','').slice(0,20),
        label:el.querySelector('input').value.trim(), type:el.querySelector('select').value,required:false});
    }
    if(chosen.length>30 || new Set(chosen.map(f=>f.label.toLowerCase())).size!==chosen.length)
      throw {reason:'Zkontroluj názvy polí. Každé musí být jiné, nejvýše 30 polí.'};
    return {preset:source.id, icons:[...icons], usage:props.querySelector('[name=usage]').value,fields:chosen};
  };
}

export function listMarkup(groups, group, list, preset) {
  return `<p>${group.private?'Jen pro mě':'Společné'}</p>` +
    (groups.length===1 ? `<input type="hidden" name="group" value="${safe(group.id)}">` :
      select('group','Skupina',Object.fromEntries(groups.map(g=>[g.id,g.name])),group.id))+
    input('name','Název seznamu',list?.name ?? (preset?.id==='custom'?'':preset?.name),'maxlength="60" required')+
    iconField(list ? list.icon : preset?.icons[0]) + saveButton(list?'Uložit':'Přidat seznam');
}
