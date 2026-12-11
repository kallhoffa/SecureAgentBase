import { describe, it, expect } from 'vitest';
import { load as yamlLoad, YAMLException } from 'js-yaml';

// GitHub rejects a workflow with unparseable YAML at trigger time — the run
// never starts and shows only "This run likely failed because of a workflow
// file issue". A stray quote in update-bundle.yml (PR #132) shipped exactly
// that: every run failed for a day. Parse every workflow here so
// `npm run check` (and the pre-push gate) catches it before merge.
//
// File contents are pulled via Vite ?raw glob imports — no node builtins, so
// the suite behaves identically under NODE_ENV=production (the git hook
// environment) and the CI coverage transform.
const modules = import.meta.glob('../../.github/workflows/*.{yml,yaml}', {
  query: '?raw',
  import: 'default',
  eager: true,
}) as Record<string, string>;

describe('GitHub Actions workflows parse as valid YAML', () => {
  const files = Object.keys(modules);

  it('finds workflow files to validate', () => {
    expect(files.length).toBeGreaterThanOrEqual(5);
  });

  for (const file of files) {
    it(`${file.split('/').pop()} parses and has a job definition`, () => {
      let doc: any;
      expect(() => {
        doc = yamlLoad(modules[file]);
      }).not.toThrow(YAMLException);
      expect(doc).toBeTruthy();
      expect(doc.jobs).toBeTruthy();
      expect(Object.keys(doc.jobs).length).toBeGreaterThan(0);
    });
  }
});
