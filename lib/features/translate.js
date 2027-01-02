// The viewer's side of the portal in other languages. Safe in the browser.
//
// Pages are written in English and translated by their English text: a phrase
// with no entry simply stays in English. Numbers and times inside a phrase are
// matched as {n}, in order, so one entry covers '3 of 12 watched' and the rest.
// A dictionary is downloaded only by someone who uses it.
export const LANGUAGES = { en: 'English', es: 'Español', fr: 'Français', pt: 'Português', zh: '简体中文' };
export const isLanguage = (code) => typeof code === 'string' && Object.hasOwn(LANGUAGES, code);

const LOADERS = {
  es: () => import('./languages/es'),
  fr: () => import('./languages/fr'),
  pt: () => import('./languages/pt'),
  zh: () => import('./languages/zh'),
};

// What a browser asks for ('es-MX', 'pt-BR') -> one of ours, or 'en'.
export function preferred(tags) {
  for (const tag of tags || []) {
    const code = String(tag).toLowerCase().split('-')[0];
    if (isLanguage(code)) return code;
  }
  return 'en';
}

const NUMBER = /\d+(?:[:.,]\d+)*/g;

const keepSpace = (text, phrase) => `${/^\s/.test(text) ? ' ' : ''}${phrase}${/\s$/.test(text) ? ' ' : ''}`;

// The translation, or null when there is none. Space around it is kept.
export function translateWith(dictionary, text) {
  const phrase = text.replace(/\s+/g, ' ').trim();
  if (!phrase || phrase.length > 400) return null;
  const numbers = [];
  const exact = dictionary[phrase];
  const found =
    typeof exact === 'string'
      ? exact
      : dictionary[
          phrase.replace(NUMBER, (number) => {
            numbers.push(number);
            return '{n}';
          })
        ];
  if (typeof found !== 'string') {
    // 'Due today · 2 of 5 left' is two phrases on one line.
    const parts = phrase.split(' · ');
    const done = parts.length > 1 ? parts.map((part) => translateWith(dictionary, part)) : [];
    if (!done.some(Boolean)) return null;
    return keepSpace(text, parts.map((part, i) => done[i] || part).join(' · '));
  }
  const filled = found.replace(/\{n\}/g, () => numbers.shift() ?? '');
  return keepSpace(text, filled);
}

export async function dictionaryFor(language) {
  const load = Object.hasOwn(LOADERS, language) ? LOADERS[language] : null;
  return load ? (await load()).default : null;
}

// A function from English to the given language, for email.
export async function translator(language) {
  const dictionary = await dictionaryFor(language);
  return (text) => (dictionary && translateWith(dictionary, text)) || text;
}
