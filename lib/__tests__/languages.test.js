// The viewer's side in other languages (lib/features/translate.js). The same
// file in each portal.
import { describe, expect, it } from 'vitest';
import { dictionaryFor, LANGUAGES, preferred, translateWith, translator } from '../features/translate';

const others = Object.keys(LANGUAGES).filter((code) => code !== 'en');
const count = (text) => text.split('{n}').length - 1;

describe('languages', () => {
  it('all cover the same phrases, with the same numbers in each', async () => {
    const [first, ...rest] = await Promise.all(others.map(dictionaryFor));
    for (const words of rest) expect(Object.keys(words)).toEqual(Object.keys(first));
    for (const code of others) {
      for (const [english, translated] of Object.entries(await dictionaryFor(code))) {
        expect(translated.trim(), `${code}: ${english}`).toBeTruthy();
        expect(count(translated), `${code}: ${english}`).toBe(count(english));
      }
    }
  });

  it('fill in numbers and times in order, and keep the space around a phrase', async () => {
    const es = await dictionaryFor('es');
    expect(translateWith(es, ' 3 of 12 watched ')).toBe(' 3 de 12 vistos ');
    expect(translateWith(es, 'Copy link at 1:02:03')).toBe('Copiar enlace en 1:02:03');
    expect(translateWith(es, 'Due today · 2 of 5 left')).toBe('Vence hoy · quedan 2 de 5');
  });

  it('leave anything else alone', async () => {
    const es = await dictionaryFor('es');
    for (const text of ['A sermon title', '12', '', 'constructor', 'x'.repeat(5000)]) expect(translateWith(es, text)).toBe(null);
    expect((await translator('en'))('Live now')).toBe('Live now');
    expect((await translator('constructor'))('Live now')).toBe('Live now');
  });

  it('follow the browser when nothing was chosen', () => {
    expect([preferred(['de', 'pt-BR']), preferred(['zh-Hant-TW']), preferred(['de']), preferred(undefined)]).toEqual(['pt', 'zh', 'en', 'en']);
  });
});
