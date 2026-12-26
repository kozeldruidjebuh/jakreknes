import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const css = readFileSync(new URL('../src/shell.css', import.meta.url), 'utf8');
function palette(selector) {
  const block = css.split(selector + ' {')[1].split('}')[0];
  return Object.fromEntries(
    [...block.matchAll(/--(\w+): #([0-9a-f]+);/g)].map(([, name, value]) => [name, value]),
  );
}
function luminance(hex) {
  const rgb = (hex.length === 3 ? [...hex].map((v) => v + v) : hex.match(/../g)).map((channel) => {
    const v = parseInt(channel, 16) / 255;
    return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * rgb[0] + 0.7152 * rgb[1] + 0.0722 * rgb[2];
}
for (const theme of ['light', 'nature', 'dark']) {
  test(theme + ' text and state contrast', () => {
    const colors = {
      ...palette('body'),
      ...(theme === 'light' ? {} : palette("body[data-theme='" + theme + "']")),
    };
    for (const pair of [
      'ink paper',
      'ink bg',
      'muted bg',
      'muted paper',
      'accent bg',
      'accent paper',
      'on accent',
      'accent soft',
      'green mint',
      'warning bg',
      'ink soft',
    ]) {
      const [a, b] = pair.split(' ').map((key) => luminance(colors[key]));
      assert.ok((Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05) >= 4.5, pair);
    }
  });
}
