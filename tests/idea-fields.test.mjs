import test from 'node:test';
import assert from 'node:assert/strict';
import { readIdea, options } from '../src/idea-fields.js';

const type = {
  kind: 'sample',
  version: 2,
  name: '<Test>',
  fields: [
    { key: 'price', label: 'Cena', type: 'money' },
    { key: 'available', label: 'Volno', type: 'boolean' },
    { key: 'website', label: '<Odkaz>', type: 'url' },
  ],
};
const row = {
  title: '<b>Titulek</b>',
  memo: 'Private',
  profile: {
    kind: 'sample',
    version: 2,
    usage: 'once',
    values: {
      price: { amount: 0, currency: 'CZK' },
      available: false,
      website: 'https://example.org/',
    },
  },
};
test('preview keeps zero and false and excludes active links and private notes', () => {
  const html = readIdea(row, type, false);
  assert.match(html, /0 Kč/);
  assert.match(html, />Ne</);
  assert.match(html, /https:\/\/example.org/);
  assert.doesNotMatch(html, /<a |Private|<b>|<Test>|<Odkaz>/);
});
test('detail respects original labels and version and only links web URLs', () => {
  assert.match(readIdea(row, type), /rel="noopener noreferrer"/);
  assert.throws(() => readIdea(row, { ...type, version: 3 }));
  const invalid = structuredClone(row);
  invalid.profile.values.website = 'javascript:alert(1)';
  assert.doesNotMatch(readIdea(invalid, type), /<a /);
  assert.match(readIdea({ ...row, private: true }, type), /Private/);
});
test('selection labels remain plain text and original place remains visible', () => {
  assert.doesNotMatch(options({ x: '</option><img>' }, 'x'), /<img>/);
  assert.match(readIdea({ ...row, place: 'Galerie' }, type), /Galerie/);
});
