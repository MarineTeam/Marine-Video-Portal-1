//   feature_settings   hash, feature name -> JSON of its settings
import { db, k } from '../portal';
import { parseRecord } from './util';

const KEY = () => k('feature_settings');
// {} when nothing has been set.
export const settingsOf = async (name) => parseRecord(await db().hget(KEY(), name)) || {};
export const saveSettings = (name, value) => db().hset(KEY(), { [name]: JSON.stringify(value) });
