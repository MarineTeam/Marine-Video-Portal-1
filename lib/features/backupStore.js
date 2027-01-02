// A weekly copy of everything backup.js covers, encrypted and put in storage.
//
//   BACKUP_KEY   a long passphrase, 16 characters or more
//
// The file is useless without that passphrase, and so is a backup whose
// passphrase has been lost: it must be kept somewhere that is not this portal.
// Layout: 'PB1', a 12-byte nonce, a 16-byte tag, then the gzipped JSON the
// Backup tool also downloads, under AES-256-GCM.
import { createCipheriv, createDecipheriv, randomBytes, scryptSync } from 'node:crypto';
import { gunzipSync, gzipSync } from 'node:zlib';
import { FORMAT, readPage } from './backup';
import { getFile, listFiles, putFile, removeFile, storageOn } from './storage';

const MAGIC = Buffer.from('PB1');
const KEEP = 8;
const WEEK_MS = 6.5 * 24 * 3600 * 1000;
const NAME = /^portal-[0-9]{8}T[0-9]{6}Z\.backup$/;
export const isBackupName = (name) => typeof name === 'string' && NAME.test(name);

export function backupProblem() {
  if (!storageOn()) return 'file storage is not set up';
  if ((process.env.BACKUP_KEY || '').trim().length < 16) return 'BACKUP_KEY is not set, or is shorter than 16 characters';
  return '';
}
const keyFor = (passphrase) => scryptSync(passphrase.trim(), 'portal-backup-1', 32);

export function seal(text, passphrase) {
  const nonce = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', keyFor(passphrase), nonce);
  const data = Buffer.concat([cipher.update(gzipSync(text)), cipher.final()]);
  return Buffer.concat([MAGIC, nonce, cipher.getAuthTag(), data]);
}
// Throws when the passphrase is wrong or a byte has changed.
export function unseal(bytes, passphrase) {
  if (!bytes.subarray(0, 3).equals(MAGIC)) throw new Error('That is not one of these backups');
  const decipher = createDecipheriv('aes-256-gcm', keyFor(passphrase), bytes.subarray(3, 15), { authTagLength: 16 });
  decipher.setAuthTag(bytes.subarray(15, 31));
  return gunzipSync(Buffer.concat([decipher.update(bytes.subarray(31)), decipher.final()])).toString('utf8');
}

// Newest first.
export async function listBackups() {
  return (await listFiles('backups')).filter((f) => isBackupName(f.name)).sort((a, b) => b.name.localeCompare(a.name));
}
const madeAt = (name) =>
  Date.parse(name.slice(7, 23).replace(/^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})Z$/, '$1-$2-$3T$4:$5:$6Z'));

export async function makeBackup(now = Date.now()) {
  const entries = new Map();
  let from = '0.0';
  while (from) {
    const page = await readPage(from);
    for (const entry of page.entries) entries.set(entry.name, entry);
    from = page.next;
  }
  const made = new Date(now).toISOString();
  const text = JSON.stringify({ format: FORMAT, made, entries: [...entries.values()] });
  const name = `portal-${made.replace(/[-:]|\.\d{3}/g, '')}.backup`;
  await putFile(`backups/${name}`, seal(text, process.env.BACKUP_KEY));
  // Old ones go only after the new one is safely there.
  for (const old of (await listBackups()).slice(KEEP)) await removeFile(`backups/${old.name}`);
  return { name, items: entries.size };
}

// Called every day; does something once a week.
export async function weeklyBackup(now = Date.now()) {
  const [latest] = await listBackups();
  if (latest && now - madeAt(latest.name) < WEEK_MS) return { skipped: 'there is one from this week' };
  return makeBackup(now);
}

export async function openBackup(name) {
  const bytes = await getFile(`backups/${name}`);
  return bytes ? unseal(bytes, process.env.BACKUP_KEY) : null;
}
