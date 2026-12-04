// Discord permission bitfield — named constants, not magic numbers.
//
// Mirror of shared/discord-perms.ts — kept byte-identical by a unit test
// (src/_tests_/discord-perms.test.ts). Edit the shared file first, then copy
// here; cli/tsconfig.json rootDir prevents importing across packages.
// The invite URL must carry exactly these bits: enough for the bot to
// create/join threads and post, never enough to administer the server.
// A previous revision shipped the decimal 2147551248 with a comment
// claiming thread + view permissions it did not contain (decoded: only
// MANAGE_CHANNELS, SEND_MESSAGES, READ_MESSAGE_HISTORY, and
// USE_APPLICATION_COMMANDS). A unit test decodes this sum by name.
export const DISCORD_PERMS = {
  MANAGE_CHANNELS: 1n << 4n,
  VIEW_CHANNEL: 1n << 10n,
  SEND_MESSAGES: 1n << 11n,
  EMBED_LINKS: 1n << 14n,
  ATTACH_FILES: 1n << 15n,
  READ_MESSAGE_HISTORY: 1n << 16n,
  USE_APPLICATION_COMMANDS: 1n << 31n,
  MANAGE_THREADS: 1n << 34n,
  CREATE_PUBLIC_THREADS: 1n << 35n,
  CREATE_PRIVATE_THREADS: 1n << 36n,
  SEND_MESSAGES_IN_THREADS: 1n << 38n,
} as const;

export const DISCORD_INVITE_PERMISSIONS: string = Object.values(DISCORD_PERMS)
  .reduce((acc, bit) => acc | bit, 0n)
  .toString();

// Bits the bot must NEVER hold — any of these turns a leaked token into
// server takeover (the reason this file exists instead of a raw integer).
export const DISCORD_FORBIDDEN_PERMS = {
  ADMINISTRATOR: 1n << 3n,
  KICK_MEMBERS: 1n << 1n,
  BAN_MEMBERS: 1n << 2n,
  MANAGE_GUILD: 1n << 5n,
  MANAGE_ROLES: 1n << 28n,
  MANAGE_WEBHOOKS: 1n << 29n,
} as const;
