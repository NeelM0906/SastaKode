import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import path from 'node:path';
import { pilotRequest } from './pilot.js';

// The terminal runs on systems without Keychain, so its access token is a
// file that only the current user can read.
const folder = () => process.env.SASTAKODE_HOME || path.join(homedir(), '.sastakode');
const file = () => path.join(folder(), 'account.json');

export async function token() {
  try {
    const value = JSON.parse(await readFile(file(), 'utf8')).token;
    if (/^[0-9a-f]{64}$/.test(value)) return value;
  } catch {
    /* Not activated. */
  }
}
export async function activate(invite, fetcher) {
  if (await token()) throw Error('Already activated. Run sastakode logout first to use another code.');
  const code = invite.trim();
  if (!/^[a-f0-9]{64}$/.test(code)) throw Error('Paste the 64-character invitation code.');
  await mkdir(folder(), { recursive: true, mode: 0o700 });
  const account = await pilotRequest('redeem', code, fetcher);
  await writeFile(file(), JSON.stringify({ token: account.token }) + '\n', { mode: 0o600 });
}
export const deactivate = () => rm(file(), { force: true });
