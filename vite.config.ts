/// <reference types="vitest/config" />
import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';
import path from 'path';

export default defineConfig(({ mode, command }) => {
  const rsvpDemo = command === 'serve' && mode === 'rsvp-demo';
  const env: Record<string, string> = rsvpDemo
    ? {
        REACT_APP_FIREBASE_API_KEY: 'demo-key',
        REACT_APP_FIREBASE_PROJECT_ID: 'demo-partypass',
        REACT_APP_FIREBASE_APP_ID: 'demo-partypass',
        REACT_APP_FIREBASE_STORAGE_BUCKET: 'demo-partypass.appspot.com',
        VITE_PAYMENTS_ENABLED: process.env.PARTYPASS_TEST_CHECKOUT === '1' ? 'true' : 'false',
      }
    : loadEnv(mode, process.cwd(), ['REACT_APP_', 'VITE_']);
  if (command === 'build' && mode === 'production') {
    for (const key of ['API_KEY', 'PROJECT_ID', 'APP_ID']) {
      const name = 'FIREBASE_' + key;
      if (!(env['REACT_APP_' + name] ?? env['VITE_' + name])?.trim()) {
        throw new Error('Brak konfiguracji produkcyjnej w .env.production.local dla ' + name);
      }
    }
  }
  // The client uses dynamic lookups with both legacy and Vite names.
  const publicKeys = [
    'FIREBASE_API_KEY', 'FIREBASE_PROJECT_ID', 'FIREBASE_APP_ID',
    'FIREBASE_AUTH_DOMAIN', 'FIREBASE_STORAGE_BUCKET', 'FIREBASE_MEASUREMENT_ID',
    'FIREBASE_MESSAGING_SENDER_ID', 'GA_TRACKING_ID', 'PAYMENTS_ENABLED',
    'TURNSTILE_SITE_KEY', 'BASE_URL', 'OPENWEATHER_API_KEY',
    'EMAILJS_CONTACT_TEMPLATE_ID', 'EMAILJS_PUBLIC_KEY', 'EMAILJS_SERVICE_ID',
    'EMAILJS_REMINDER_GUEST_TEMPLATE_ID', 'EMAILJS_REMINDER_ORG_TEMPLATE_ID',
    'EMAILJS_RSVP_TEMPLATE_ID', 'EMAILJS_TEMPLATE_ID',
  ];
  const processEnv: Record<string, string> = {
    NODE_ENV: mode === 'production' ? 'production' : 'development',
  };
  for (const key of publicKeys) {
    for (const prefix of ['REACT_APP_', 'VITE_']) {
      const name = prefix + key;
      if (env[name] !== undefined) processEnv[name] = env[name];
    }
  }

  return {
    envPrefix: [],
    plugins: [react()],
    define: {
      'process.env': JSON.stringify(processEnv),
    },
    resolve: {
      alias: {
        '@': path.resolve(__dirname, './src'),
      },
    },
    server: {
      port: 3000,
      open: !rsvpDemo,
    },
    build: {
      outDir: 'dist',
      sourcemap: false,
      rollupOptions: {
        output: {
          manualChunks(id) {
            if (!id.includes('node_modules')) return;

            if (
              id.includes('/react/') ||
              id.includes('/react-dom/') ||
              id.includes('react-router') ||
              id.includes('scheduler/')
            ) {
              return 'vendor-react';
            }
            if (id.includes('/firebase/') || id.includes('@firebase/')) {
              if (
                id.includes('firebase/storage') ||
                id.includes('@firebase/storage')
              ) {
                return 'vendor-firebase-storage';
              }
              if (
                id.includes('firebase/functions') ||
                id.includes('@firebase/functions')
              ) {
                return 'vendor-firebase-functions';
              }
              if (
                id.includes('firebase/analytics') ||
                id.includes('@firebase/analytics')
              ) {
                return 'vendor-firebase-analytics';
              }
              if (
                id.includes('firebase/auth') ||
                id.includes('@firebase/auth')
              ) {
                return 'vendor-firebase-auth';
              }
              if (
                id.includes('firebase/firestore') ||
                id.includes('@firebase/firestore')
              ) {
                return 'vendor-firebase-firestore';
              }
              return 'vendor-firebase-core';
            }
            if (id.includes('@tanstack/react-query')) {
              return 'vendor-query';
            }
            if (id.includes('leaflet') || id.includes('react-leaflet')) {
              return 'vendor-leaflet';
            }
            if (id.includes('@emailjs/')) {
              return 'vendor-emailjs';
            }
          },
        },
      },
    },
    test: {
      globals: true,
      environment: 'jsdom',
      setupFiles: './src/setupTests.ts',
      css: true,
      exclude: ['**/node_modules/**', '**/dist/**', 'e2e/**', 'functions/**/*.test.cjs'],
      coverage: {
        provider: 'v8',
        reporter: ['text', 'lcov'],
      },
    },
  };
});
