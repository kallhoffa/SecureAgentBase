#!/usr/bin/env node
/**
 * Prerender the legal pages (/privacy, /terms) into public/<route>/index.html.
 *
 * The app is a Vite SPA: to a crawler, a web archiver, or Google's OAuth
 * verification scraper, /privacy and /terms are otherwise empty JS shells —
 * unreadable without hydration. Firebase serves these static snapshots via
 * explicit hosting rewrites (see firebase.json), and keeps the asset script
 * tags so JS-capable visitors still hydrate the live app.
 *
 * Run after changing src/privacy.tsx or src/terms.tsx:
 *
 *   # The local build needs a syntactically-valid (fake) Firebase config or
 *   # getAuth throws auth/invalid-api-key and React never mounts — the
 *   # snapshot comes out as an empty SPA shell. Placeholder keys are
 *   # well-formed, so init succeeds and the legal pages render offline.
 *   env -u NODE_ENV VITE_APP_ENV=production \
 *     VITE_FIREBASE_API_KEY_PRODUCTION=AIzaSyPrerenderPlaceholderKeyForLegalSnapshots9 \
 *     VITE_FIREBASE_AUTH_DOMAIN_PRODUCTION=prerender-local.firebaseapp.com \
 *     VITE_FIREBASE_PROJECT_ID_PRODUCTION=prerender-local \
 *     VITE_FIREBASE_STORAGE_BUCKET_PRODUCTION=prerender-local.appspot.com \
 *     VITE_FIREBASE_MESSAGING_SENDER_ID_PRODUCTION=1234567890 \
 *     VITE_FIREBASE_APP_ID_PRODUCTION=1:1234567890:web:prerender \
 *     npm run build
 *   npm run preview                                 # in one terminal
 *   node scripts/prerender-legal.mjs                # in another
 *
 * IMPORTANT: delete public/privacy.html and public/terms.html before the
 * build — vite preview serves them directly (public/ is copied into the
 * build output), so a stale snapshot feeds back on itself instead of the
 * SPA rendering fresh content.
 *
 * Commits the snapshots — a stale snapshot is a false record of what the
 * terms said, so rerun in the same PR as any legal copy change.
 */
import { chromium } from '@playwright/test';
import { writeFileSync } from 'fs';

const BASE = process.env.PRERENDER_BASE || 'http://localhost:4173';
const ROUTES = ['privacy', 'terms'];

const b = await chromium.launch();
const p = await b.newPage();
for (const route of ROUTES) {
  await p.goto(`${BASE}/${route}`, { waitUntil: 'networkidle' });
  await p.waitForTimeout(2500);
  const html = await p.evaluate(() => {
    document.querySelectorAll('script[src*="gsi"]').forEach((s) => s.remove());
    // The prerender runs against localhost:4173, where the environment
    // banner renders its LOCALHOST state. A legal snapshot must never
    // carry it — production visitors see no banner at all (and the
    // hydrated app re-renders the correct one anyway).
    document.querySelectorAll('[data-environment-banner]').forEach((el) => el.remove());
    return '<!DOCTYPE html>\n' + document.documentElement.outerHTML;
  });
  // Flat file + cleanUrls (firebase.json): /terms serves terms.html directly,
  // no directory and no 308 redirect.
  writeFileSync(
    `public/${route}.html`,
    `<!-- Prerendered snapshot — regenerate with scripts/prerender-legal.mjs after changing src/${route}.tsx -->\n${html}`
  );
  console.log(`${route}: ${(html.length / 1024).toFixed(0)}KB`);
}
await b.close();
