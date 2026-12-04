import { describe, it, expect } from 'vitest';
import { readFileSync } from 'fs';
import { DISCORD_PERMS, DISCORD_INVITE_PERMISSIONS, DISCORD_FORBIDDEN_PERMS } from '../../shared/discord-perms';

describe('Discord invite bitfield', () => {
  it('CLI mirror is byte-identical to the shared canonical file', () => {
    // cli/tsconfig rootDir prevents a cross-package import; this test is the
    // sync gate instead (same pattern as the startup-script check in CI).
    const sharedFile = readFileSync('shared/discord-perms.ts', 'utf-8');
    const cliFile = readFileSync('cli/src/lib/discord-perms.ts', 'utf-8');
    // strip the mirror header comment lines before comparing
    const stripHeader = (s: string) => s.replace(/^\/\/.*\n/gm, '');
    expect(stripHeader(sharedFile)).toBe(stripHeader(cliFile));
  });

  it('carries every permission the bot needs', () => {
    const v = BigInt(DISCORD_INVITE_PERMISSIONS);
    for (const bit of Object.values(DISCORD_PERMS)) {
      expect(v & bit).toBe(bit);
    }
  });

  it('holds none of the server-takeover bits', () => {
    const v = BigInt(DISCORD_INVITE_PERMISSIONS);
    for (const bit of Object.values(DISCORD_FORBIDDEN_PERMS)) {
      expect(v & bit).toBe(0n);
    }
  });
});
