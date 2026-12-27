import { readFile, unlink, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';

// The Functions emulator loads .secret.local when a callable first runs.
// An empty allowlist keeps SMS disabled for every account in this suite.
export default async function setup() {
  if (
    process.env.GCLOUD_PROJECT !== 'demo-partypass' ||
    process.env.FIRESTORE_EMULATOR_HOST !== '127.0.0.1:8080'
  ) {
    throw new Error('Testy wymagają lokalnych emulatorów demo-partypass.');
  }

  const path = resolve(__dirname, '../functions/.secret.local');
  const sms = {
    sid: 'AC' + '0'.repeat(32),
    token: 'demo',
    from: 'PartyPass',
    origin: 'https://demo.example.test',
    users: [],
  };
  const fixture = `SMS_CONFIG='${JSON.stringify(sms)}'\n`;
  try {
    await writeFile(path, fixture, { flag: 'wx', mode: 0o600 });
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'EEXIST') return;
    throw error;
  }

  return async () => {
    try {
      if ((await readFile(path, 'utf8')) === fixture) await unlink(path);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
    }
  };
}
