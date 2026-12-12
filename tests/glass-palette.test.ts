import { expect, test } from 'bun:test';
import { readFileSync, readdirSync } from 'node:fs';
import { STAGES } from '../web/src/glass/model';
import { K, glsl, mix, tint } from '../web/src/glass/palette';

// The glass wears the site's palette, the cosmos one (Egyptian blue base, gold accent), and its
// type. Its colours are the tokens of web/src/theme.css, written once in glass/palette.ts as the
// browser resolves them (a browser test compares each with the live token); nothing else under
// web/src/glass names a colour.

const dir = `${import.meta.dir}/../web/src/glass`;
const theme = readFileSync(`${import.meta.dir}/../web/src/theme.css`, 'utf8');
/** The palette as plain strings, to compare with what the stylesheet says. */
const P: Record<string, string> = K;
const token = (name: string): string => theme.match(new RegExp(`--${name}:\\s*(#[0-9a-f]{6});`))![1];

test('the tokens the theme writes as plain colours are the same in the palette', () => {
  expect(P.base).toBe(token('base'));
  expect(P.accent).toBe(token('accent'));
  expect(P.exposed).toBe(token('stage-exposed'));
  expect(P.protected).toBe(token('stage-protected'));
  expect(P.ready).toBe(token('stage-ready'));
  expect(P.base).toBe('#1034a6');
  expect(P.accent).toBe('#e0b85c');
});

test('a host is the colour its stage has everywhere on the site', () => {
  expect(STAGES.exposed.color).toBe(K.exposed);
  expect(STAGES['at-risk'].color).toBe(K.accent);
  expect(STAGES.protected.color).toBe(K.protected);
  expect(STAGES.ready.color).toBe(K.ready);
  expect(STAGES.unreachable.color).toBe(K.textFaint);
  expect(STAGES.inconclusive.color).toBe(K.textFaint);
});

test('no file of the glass names a colour of its own: the palette is the only place', () => {
  const named: string[] = [];
  for (const file of readdirSync(dir).filter((f) => /\.(ts|css)$/.test(f) && f !== 'palette.ts')) {
    readFileSync(`${dir}/${file}`, 'utf8')
      .split('\n')
      .forEach((line, i) => {
        // A hex colour, an rgb()/hsl() colour, a three.js hex number, or a GLSL colour written out in numbers.
        if (/#[0-9a-f]{6}\b|#[0-9a-f]{3}\b(?![0-9a-z-])|\b(rgba?|hsla?)\(\s*\d|0x[0-9a-f]{6}\b|vec3\(\s*\d*\.\d+\s*,/i.test(line)) named.push(`${file}:${i + 1}`);
      });
  }
  expect(named).toEqual([]);
});

test('the stylesheet of the glass takes its colours and its type from the site', () => {
  const css = readFileSync(`${dir}/glass.css`, 'utf8');
  expect(css).toContain('var(--font-ui)');
  expect(css).toContain('var(--base)');
  expect(css).toContain('var(--bg)');
  expect(css).not.toContain('Rajdhani');
  // The typeface the instrument once carried is no longer shipped.
  expect(readFileSync(`${import.meta.dir}/../package.json`, 'utf8')).not.toContain('rajdhani');
  expect(readFileSync(`${dir}/mount.ts`, 'utf8')).not.toContain('Rajdhani');
});

test('tints, mixes and shader colours are made from the palette', () => {
  expect(tint('#1034a6', 0.5)).toBe('rgba(16, 52, 166, 0.5)');
  expect(mix('#000000', '#ffffff', 0.5)).toBe('#808080');
  expect(mix(K.base, K.accent, 0)).toBe(K.base);
  expect(glsl('#ff8000')).toBe('vec3(1.000, 0.502, 0.000)');
  expect(glsl('#804020', 2)).toBe('vec3(1.004, 0.502, 0.251)');
});
