import { describe, it, expect } from 'vitest';
import { DISCORD_PERMS, DISCORD_INVITE_PERMISSIONS, DISCORD_FORBIDDEN_PERMS } from '../../shared/discord-perms';
// ?raw reads (the repo's precedent for cross-file imports) — node builtins
// are unavailable in the jsdom test environment.
import cliMirror from '../../cli/src/lib/discord-perms.ts?raw';
import sharedFile from '../../shared/discord-perms.ts?raw';

describe('Discord invite bitfield', () => {
  it('CLI mirror is byte-identical to the shared canonical file', () => {
    // cli/tsconfig rootDir prevents a cross-package import; this test is the
    // sync gate instead (same pattern as the startup-script check in CI).
    // Comment lines are stripped before comparing — the mirror carries a
    // short header naming its canonical source.
    const stripComments = (s: string) => s.replace(/^\/\/.*\n/gm, '');
    expect(stripComments(cliMirror)).toBe(stripComments(sharedFile));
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
