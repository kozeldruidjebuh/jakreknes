import { safe } from './ui.js';
import { iconSvg } from './icon-picker.js';

export function mapSummary(nodes, rpg = false) {
  const count = (state) => nodes.filter((n) => n.p.state === state).length;
  return `<div class="gm-summary"><span class="gc-scheme">${rpg ? iconSvg('crown') + ' RPG strom' : iconSvg('map-trifold') + ' Herní mapa'}</span>
    <span>Splněno ${count('achieved')} z ${nodes.length} · Zamčeno ${count('locked')}</span>
    <select aria-label="Najít cíl ${rpg ? 've stromu' : 'na mapě'}" data-find-goal>${nodes
      .map(
        (n) =>
          `<option value="${safe(n.id)}">${safe(n.body.title)}${n.side ? ' · vedlejší' : ''}</option>`,
      )
      .join('')}</select></div>`;
}

export function stop(n, label, status, rpg = false) {
  if(n.veil)return `<button type="button" class="gc-node gm-stop gm-locked gv-${n.veil==='secret'?'secret':'fog'}" data-node="${safe(n.id)}" aria-label="${safe(n.body.title)}"><span class="gm-disc">${status}</span></button>`;
  const { state, target, amount } = n.p;
  const done = Math.min(amount, target);
  const gate = n.parents.length < 2 ? '' : n.gate === 'all' ? 'Všechny' : n.gate==='any'?'Stačí jeden':'Alespoň '+n.gate.slice(4);
  const branch = n.side ? (rpg ? 'Vedlejší' : 'Odbočka') : '';
  const tags = [branch, gate].filter(Boolean).join(' · ');
  const name = [
    n.body.title,
    label,
    done + ' z ' + target,
    branch,
    gate && gate + ' z ' + n.parents.length + ' předchozích cílů',
  ]
    .filter(Boolean)
    .join(' · ');
  return `<button type="button" class="gc-node gm-stop gm-${state}" data-node="${safe(n.id)}"
      aria-label="${safe(name)}" title="${safe(name)}">
    <span class="gm-disc">
      <svg class="gm-ring" viewBox="0 0 84 84" aria-hidden="true">
        <circle cx="42" cy="42" r="38"/><circle cx="42" cy="42" r="38" pathLength="100"
          stroke-dasharray="${target > 0 ? (100 * done) / target : 0} 100"/>
      </svg>
      ${rpg && state === 'locked' ? status : iconSvg(n.body.icon || 'flag')}${rpg && state === 'locked' ? '' : '<span class="gm-state">' + status + '</span>'}
    </span>
    <span class="gm-label"><strong>${safe(n.body.title)}</strong><small>${label} · ${done}/${target}</small></span>
    ${tags ? `<span class="gm-tags">${tags}</span>` : ''}
  </button>`;
}

// The anchor is the centre of the round stop, above its caption.
export function trail(a, b) {
  const x = a.x + 102,
    y = a.y + 46,
    dx = b.x - a.x,
    dy = b.y - a.y;
  const length = Math.hypot(dx, dy) || 1;
  const bend = Math.min(74, length * 0.26) / length;
  const u = x + dx * 0.4 - dy * bend,
    v = y + dy * 0.4 + dx * bend;
  const w = x + dx * 0.6 + dy * bend,
    z = y + dy * 0.6 - dx * bend;
  // Keep the direction arrow away from the typical crossing at the midpoint.
  const t = length > 240 ? 0.36 : 0.5;
  const mix = (a, b) => a + (b - a) * t;
  function split(a, b, c, d) {
    const ab = mix(a, b),
      bc = mix(b, c),
      cd = mix(c, d);
    const left = mix(ab, bc),
      right = mix(bc, cd);
    return [ab, left, mix(left, right), right, cd, d];
  }
  const xs = split(x, u, w, x + dx),
    ys = split(y, v, z, y + dy);
  const pts = xs.map((v, i) => v + ' ' + ys[i]);
  return `M${x} ${y} C${pts.slice(0, 3).join(' ')} C${pts.slice(3).join(' ')}`;
}

export function lineage(a, b) {
  const x = a.x + 102,
    y = a.y + 46;
  const dx = b.x - a.x,
    dy = b.y - a.y;
  // Leave the caption below the upper node clear on short vertical links.
  const t = dy < 0 ? 0.34 : 0.66;
  return `M${x} ${y} L${x + t * dx} ${y + t * dy} L${x + dx} ${y + dy}`;
}

export function route(links, child, parent, rpg = false) {
  const svg = (tag) => document.createElementNS(links.namespaceURI, tag);
  const group = svg('g'),
    rim = svg('path'),
    path = svg('path');
  group.classList.add('gm-route');
  group.classList.toggle('gm-branch', child.side);
  group.classList.toggle('gm-passed', parent.p.state === 'achieved');
  path.setAttribute('marker-mid', 'url(#gm-arrow)');
  group.append(rim, path);
  links.append(group);
  return {
    parent: parent.id,
    child: child.id,
    draw(a, b) {
      const d = rpg ? lineage(a, b) : trail(a, b);
      rim.setAttribute('d', d);
      path.setAttribute('d', d);
    },
  };
}

export const arrow = `<marker id="gm-arrow" viewBox="0 0 20 20" refX="10" refY="10"
  markerWidth="20" markerHeight="20" markerUnits="userSpaceOnUse" orient="auto">
  <circle cx="10" cy="10" r="10" fill="var(--paper)"/>
  <path d="M7 4L14 10 7 16Z"/></marker>`;

const pine = (x, y, scale) =>
  `<use href="#gm-pine" transform="translate(${x} ${y}) scale(${scale})"/>`;

// Decorative scenery has no dependency on rewards, membership or progress.
export const scenery = `<svg class="gm-scenery" aria-hidden="true" viewBox="0 0 800 600"
  preserveAspectRatio="none">
  <defs>
    <linearGradient id="gm-sky" x2="0" y2="1">
      <stop stop-color="var(--gm-sky)"/><stop offset="1" stop-color="var(--paper)"/>
    </linearGradient>
    <g id="gm-pine"><path d="M-2 0V-14H2V0Z M0-68L-14-38H-9L-19-22H-12L-23-8H23L12-22H19L9-38H14Z"/></g>
  </defs>
  <rect width="800" height="600" fill="url(#gm-sky)"/>
  <g fill="var(--paper)" opacity=".8"><path d="M40 89q0-15 17-15a22 22 0 0143 2q20-6 23 13Z"/>
    <path d="M486 124q4-17 26-15a26 26 0 0151-2q28-6 31 17Z"/></g>
  <g stroke="var(--muted)" stroke-width="2.5" stroke-linecap="round" fill="none" opacity=".6">
    <path d="M193 65q8 0 13 8 5-8 13-8M229 47q6 0 10 6 4-6 10-6"/></g>
  <path d="M0 245L107 115 207 215 344 84 510 244 654 150 800 239V600H0Z" fill="var(--gm-far)"/>
  <path d="M65 166L107 115 151 159 126 151 113 165 98 151ZM278 147L344 84 408 146 365 129 346 149 322 130Z" fill="var(--paper)" opacity=".8"/>
  <path d="M0 167Q166 307 350 241T800 181V600H0Z" fill="var(--gm-hill)"/>
  <path d="M0 335Q155 215 396 335T800 243V600H0Z" fill="var(--gm-field)"/>
  <path d="M0 389Q280 464 602 352T800 390V600H0Z" fill="var(--gm-lake)"/>
  <g fill="none" stroke="var(--paper)" stroke-width="3" stroke-linecap="round" opacity=".7">
    <path d="M340 471h44m-27 12h72m-15-39h32m60-34h46m-194 117h124"/></g>
  <path d="M0 343Q113 365 188 462T551 600H0ZM800 374Q702 400 714 464T486 600H800Z" fill="var(--gm-near)"/>
  <g fill="var(--gm-wood)">${[
    [36, 380, 1.3],
    [70, 397, 0.85],
    [117, 431, 1.45],
    [148, 454, 0.86],
    [218, 536, 1.1],
    [244, 553, 0.68],
    [764, 396, 1.4],
    [738, 435, 1],
    [775, 490, 1.7],
    [690, 536, 0.8],
    [656, 557, 1.25],
  ]
    .map((a) => pine(...a))
    .join('')}</g>
</svg><span class="gm-sun" aria-hidden="true"></span>`;
