import { describe, expect, it, afterEach } from 'vitest';
import { firebaseAuthDomain, readEnv, requireEnv } from './env';

describe('readEnv', () => {
  const original = { ...process.env };

  afterEach(() => {
    process.env = { ...original };
  });

  it('reads REACT_APP_ prefixed variables', () => {
    process.env.REACT_APP_FIREBASE_API_KEY = 'react-key';
    expect(readEnv('FIREBASE_API_KEY')).toBe('react-key');
  });

  it('falls back to VITE_ prefixed variables', () => {
    delete process.env.REACT_APP_FIREBASE_API_KEY;
    process.env.VITE_FIREBASE_API_KEY = 'vite-key';
    expect(readEnv('FIREBASE_API_KEY')).toBe('vite-key');
  });

  it('prefers REACT_APP_ over VITE_', () => {
    process.env.REACT_APP_FIREBASE_API_KEY = 'react-key';
    process.env.VITE_FIREBASE_API_KEY = 'vite-key';
    expect(readEnv('FIREBASE_API_KEY')).toBe('react-key');
  });

  it('uses the Firebase project domain when no auth domain is configured', () => {
    delete process.env.REACT_APP_FIREBASE_AUTH_DOMAIN;
    delete process.env.VITE_FIREBASE_AUTH_DOMAIN;
    expect(firebaseAuthDomain('demo-partypass')).toBe('demo-partypass.firebaseapp.com');
    expect(firebaseAuthDomain()).toBeUndefined();
  });

  it('preserves custom auth domains and ignores blank values', () => {
    process.env.REACT_APP_FIREBASE_AUTH_DOMAIN = '  ';
    process.env.VITE_FIREBASE_AUTH_DOMAIN = 'login.example.com';
    expect(firebaseAuthDomain('demo-partypass')).toBe('login.example.com');
    process.env.REACT_APP_FIREBASE_AUTH_DOMAIN = ' auth.example.com ';
    expect(firebaseAuthDomain('demo-partypass')).toBe('auth.example.com');
  });

  it('requireEnv throws when missing', () => {
    delete process.env.REACT_APP_MISSING_VAR;
    delete process.env.VITE_MISSING_VAR;
    expect(() => requireEnv('MISSING_VAR')).toThrow(/Missing environment variable/);
  });
});
