import { describe, it, expect } from 'vitest';
import { validate } from '../guardrails/validate';
import { SCHEMAS } from '../framework/infra-setup/schemas';

const projectIdSchema = { projectId: SCHEMAS.projectId };
const githubPatSchema = { githubPat: SCHEMAS.githubPat };
const discordBotTokenSchema = { discordBotToken: SCHEMAS.discordBotToken };
const discordClientIdSchema = { discordClientId: SCHEMAS.discordClientId };
const vmMachineTypeSchema = { vmMachineType: SCHEMAS.vmMachineType };

describe('SCHEMAS.projectId', () => {
  it('accepts a valid GCP project ID', () => {
    expect(validate({ projectId: 'agentbase-staging' }, projectIdSchema)).toBeNull();
  });

  it('rejects empty/missing project ID', () => {
    expect(validate({ projectId: '' }, projectIdSchema)).toEqual({ projectId: 'Project ID is required' });
  });

  it('rejects project IDs starting with a digit', () => {
    expect(validate({ projectId: '1agentbase' }, projectIdSchema)).not.toBeNull();
  });

  it('rejects project IDs with underscores or uppercase', () => {
    expect(validate({ projectId: 'My_Project' }, projectIdSchema)).not.toBeNull();
  });

  it('rejects project IDs shorter than 6 characters', () => {
    expect(validate({ projectId: 'ab-1' }, projectIdSchema)).not.toBeNull();
  });
});

describe('SCHEMAS.githubPat', () => {
  it('accepts a classic PAT', () => {
    expect(validate({ githubPat: 'ghp_' + 'a'.repeat(36) }, githubPatSchema)).toBeNull();
  });

  it('accepts a fine-grained PAT', () => {
    expect(validate({ githubPat: 'github_pat_' + 'a'.repeat(80) }, githubPatSchema)).toBeNull();
  });

  it('rejects non-PAT strings', () => {
    expect(validate({ githubPat: 'not-a-token' }, githubPatSchema)).not.toBeNull();
  });
});

describe('SCHEMAS.discordBotToken', () => {
  it('accepts a realistic bot token', () => {
    const token = `${'A'.repeat(24)}.${'B'.repeat(6)}.${'C'.repeat(27)}`;
    expect(validate({ discordBotToken: token }, discordBotTokenSchema)).toBeNull();
  });

  it('rejects tokens with spaces or symbols', () => {
    expect(validate({ discordBotToken: 'bad token!!' }, discordBotTokenSchema)).not.toBeNull();
  });

  it('rejects empty tokens', () => {
    expect(validate({ discordBotToken: '' }, discordBotTokenSchema)).toEqual({ discordBotToken: 'Discord bot token is required' });
  });
});

describe('SCHEMAS.discordClientId', () => {
  it('accepts a numeric snowflake ID', () => {
    expect(validate({ discordClientId: '123456789012345678' }, discordClientIdSchema)).toBeNull();
  });

  it('rejects non-numeric client IDs', () => {
    expect(validate({ discordClientId: 'not-a-number' }, discordClientIdSchema)).not.toBeNull();
  });
});

describe('SCHEMAS.vmMachineType', () => {
  it('accepts valid machine types', () => {
    expect(validate({ vmMachineType: 'e2-medium' }, vmMachineTypeSchema)).toBeNull();
    expect(validate({ vmMachineType: 'n2-standard-8' }, vmMachineTypeSchema)).toBeNull();
  });

  it('rejects machine types with uppercase or spaces', () => {
    expect(validate({ vmMachineType: 'E2 medium' }, vmMachineTypeSchema)).not.toBeNull();
  });
});

