//   languages   hash, email -> language code, for people who chose one
import { db, k } from '../portal';
import { isLanguage } from './translate';

const KEY = () => k('languages');
export async function languageOf(email) {
  const code = await db().hget(KEY(), email);
  return isLanguage(code) ? code : null;
}
export const setLanguage = (email, code) => db().hset(KEY(), { [email]: code });
export const forgetLanguage = (email) => db().hdel(KEY(), email);
