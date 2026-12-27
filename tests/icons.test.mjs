import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { catalog } from '../src/icon-catalog.js';
import { iconField, iconSvg, searchIcons } from '../src/icon-picker.js';

test('120 distinct choices in ten categories with local symbols', () => {
  const sprite = readFileSync(new URL('../src/phosphor.svg', import.meta.url), 'utf8');
  assert.equal(catalog.length, 120);
  assert.equal(new Set(catalog.map(i => i.id)).size, 120);
  assert.equal(new Set(catalog.map(i => i.category)).size, 10);
  for (const { id, label, category, terms } of catalog) {
    assert.match(id, /^[a-z][a-z0-9-]{0,39}$/);
    assert.ok(sprite.includes('<symbol id="' + id + '"'));
    for (const query of [label, ...terms.split(',')]) {
      const folded = query.normalize('NFD').replace(/\p{M}/gu, '').toUpperCase();
      assert.ok(searchIcons(folded, category).some(i => i.id === id));
    }
  }
  assert.equal(searchIcons('gear').length, 0);
  assert.deepEqual(searchIcons('PUL SRDCE').map(i => i.id), ['heart-half']);
});

test('historical values survive editing without becoming markup or new choices', () => {
  for (const [old, id] of Object.entries({
    film: 'film-strip', clapper: 'film-slate', map: 'map-trifold',
    music: 'music-notes', sparkles: 'sparkle',
  })) {
    assert.equal(iconSvg(old), iconSvg(id));
    assert.ok(iconField(old).includes('value="' + old + '"'));
    assert.ok(!catalog.some(item => item.id === old));
  }
  assert.equal(iconSvg('constructor'), iconSvg('star'));
  assert.doesNotMatch(iconField('"><script>'), /<script>/);
  assert.match(iconField(null, true), /value="star"/);
  assert.match(iconField(null), /value=""/);
});
