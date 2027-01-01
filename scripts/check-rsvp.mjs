import { randomUUID } from 'node:crypto';
import { loadEnv } from 'vite';

// Check the same project and region as a normal Vite session. Never accept
// a real invitation link on the command line or submit a guest response.
const env = loadEnv('development', process.cwd(), [
  'REACT_APP_FIREBASE_PROJECT_ID',
  'VITE_FIREBASE_PROJECT_ID',
]);
const project =
  env.REACT_APP_FIREBASE_PROJECT_ID ?? env.VITE_FIREBASE_PROJECT_ID;
if (!project || !/^[a-z][a-z0-9-]+$/.test(project)) {
  throw new Error('Sprawdź FIREBASE_PROJECT_ID w konfiguracji deweloperskiej.');
}
const origin = 'http://localhost:3001';
const base = `https://europe-west1-${project}.cloudfunctions.net`;

async function check(name) {
  const url = `${base}/${name}`;
  const preflight = await fetch(url, {
    method: 'OPTIONS',
    headers: {
      Origin: origin,
      'Access-Control-Request-Method': 'POST',
      'Access-Control-Request-Headers': 'content-type',
    },
    redirect: 'manual',
    signal: AbortSignal.timeout(30000),
  });
  if (!preflight.ok) {
    throw new Error(
      `HTTP ${preflight.status} przy sprawdzaniu dostępu z przeglądarki`
    );
  }
  if (
    !['*', origin].includes(
      preflight.headers.get('access-control-allow-origin')
    )
  ) {
    throw new Error('Brak zgody CORS na dostęp z localhost.');
  }
  // An unknown ID must return null. An empty write request must be rejected
  // by the callable before looking up a guest or updating any documents.
  const read = name === 'readInvitation';
  const response = await fetch(url, {
    method: 'POST',
    headers: { Origin: origin, 'Content-Type': 'application/json' },
    body: JSON.stringify({ data: read ? { token: randomUUID() } : {} }),
    redirect: 'manual',
    signal: AbortSignal.timeout(30000),
  });
  const body = await response.json().catch(() => null);
  const valid = read
    ? response.ok && body?.result === null
    : response.status === 400 && body?.error?.status === 'INVALID_ARGUMENT';
  if (!valid)
    throw new Error(`Nieoczekiwana odpowiedź HTTP ${response.status}`);
}

console.log(`Projekt ${project}, region europe-west1`);
for (const name of ['readInvitation', 'processRSVPResponse']) {
  try {
    await check(name);
    console.log(`✓ ${name} działa`);
  } catch (error) {
    console.error(`✗ ${name} — ${error.message}`);
    process.exitCode = 1;
  }
}
