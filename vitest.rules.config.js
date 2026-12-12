import { defineConfig } from 'vitest/config';

// Dedicated config for the Firestore security rules suite. The main
// vitest.config.js excludes src/_tests_/firestore-rules.test.js so
// `npm run test:ci` stays emulator-free; Vitest treats CLI path arguments as
// name filters rather than exclude overrides, so `npm run test:rules` points here.
export default defineConfig({
  test: {
    environment: 'node',
    include: ['src/_tests_/firestore-rules.test.js'],
    testTimeout: 15000,
    hookTimeout: 15000,
  },
});
