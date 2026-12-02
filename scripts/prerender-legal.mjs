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
 *   npm run build && npm run preview        # in one terminal
 *   node scripts/prerender-legal.mjs        # in another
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
