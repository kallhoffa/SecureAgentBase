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

describe('GitHub Actions workflow expression limits', () => {
  // GitHub Actions rejects workflows at validation time if any expression-evaluated
  // scalar (including `run:` steps containing `${{ }}`) exceeds 21,000 characters.
  const MAX_ACTIONS_EXPR_LENGTH = 21000;
  const workflowRawFiles = import.meta.glob('../../.github/workflows/*.{yml,yaml}', {
    query: '?raw',
    import: 'default',
    eager: true,
  }) as Record<string, string>;

  function extractRunBlocks(content: string): Array<{ startLine: number; length: number }> {
    const lines = content.split(/\r?\n/);
    const blocks: Array<{ startLine: number; length: number }> = [];

    for (let i = 0; i < lines.length; i += 1) {
      const line = lines[i];
      const match = line.match(/^(\s*)(?:-\s+)?run:\s*(.*)$/);
      if (!match) continue;

      const keyCol = line.indexOf('run:');
      const rest = match[2].trim();
      const startLine = i + 1;

      if (rest === '' || /^[|>][+-]?\d*(?:\s+#.*)?$/.test(rest)) {
        const bodyLines: string[] = [];
        let j = i + 1;
        while (j < lines.length) {
          const next = lines[j];
          if (next.trim() === '') {
            bodyLines.push('');
            j += 1;
            continue;
          }
          const indentMatch = next.match(/^(\s*)/);
          const indent = indentMatch ? indentMatch[1].length : 0;
          if (indent <= keyCol) break;
          bodyLines.push(next);
          j += 1;
        }
        const nonEmptyIndents = bodyLines
          .filter((l) => l.trim() !== '')
          .map((l) => {
            const m = l.match(/^(\s*)/);
            return m ? m[1].length : 0;
          });
        const minIndent = nonEmptyIndents.length > 0 ? Math.min(...nonEmptyIndents) : 0;
        const dedented = bodyLines
          .map((l) => (l.length >= minIndent ? l.slice(minIndent) : ''))
          .join('\n');
        blocks.push({ startLine, length: dedented.length });
        i = j - 1;
      } else {
        blocks.push({ startLine, length: rest.length });
      }
    }

    return blocks;
  }

  it('keeps every workflow run block below the 21,000-char expression limit', () => {
    const entries = Object.entries(workflowRawFiles).sort(([a], [b]) => a.localeCompare(b));
    expect(entries.length).toBeGreaterThan(0);

    for (const [filePath, content] of entries) {
      const blocks = extractRunBlocks(content);
      for (const block of blocks) {
        expect(
          block.length,
          `${filePath}:${block.startLine} run block is ${block.length} chars (limit ${MAX_ACTIONS_EXPR_LENGTH})`,
        ).toBeLessThan(MAX_ACTIONS_EXPR_LENGTH);
      }
    }
  });
});

describe('E2E bootstrap IAM & jq invariants', () => {
  const workflowRawFiles = import.meta.glob('../../.github/workflows/*.{yml,yaml}', {
    query: '?raw',
    import: 'default',
    eager: true,
  }) as Record<string, string>;

  const bootstrapRawFiles = import.meta.glob('../../scripts/e2e-bootstrap-*.sh', {
    query: '?raw',
    import: 'default',
    eager: true,
  }) as Record<string, string>;

  const allFiles = { ...workflowRawFiles, ...bootstrapRawFiles };

  it('never references the invalid roles/cloudresourcemanager.projectViewer role', () => {
    const entries = Object.entries(allFiles);
    expect(entries.length).toBeGreaterThan(0);

    for (const [filePath, content] of entries) {
      expect(
        content,
        `${filePath} references nonexistent GCP IAM role cloudresourcemanager.projectViewer (use roles/browser)`,
      ).not.toContain('cloudresourcemanager.projectViewer');
    }
  });

  it('never uses invalid jq `|| []` fallback syntax (must use `// []`)', () => {
    for (const [filePath, content] of Object.entries(allFiles)) {
      expect(
        content,
        `${filePath} uses invalid jq operator \`|| []\` which compile-fails and can make leak checks fail open; use \`// []\``,
      ).not.toMatch(/\|\|\s*\[\s*\]/);
    }
  });

  it('grants and verifies roles/browser in both deploy workflows and bootstrap scripts', () => {
    const required = [
      '../../.github/workflows/firebase-deploy.yml',
      '../../.github/workflows/firebase-deploy-staging.yml',
      '../../scripts/e2e-bootstrap-release.sh',
      '../../scripts/e2e-bootstrap-staging.sh',
    ];
    for (const key of required) {
      expect(allFiles[key], `missing expected file ${key}`).toBeDefined();
      expect(allFiles[key], `${key} must include roles/browser`).toContain('roles/browser');
      expect(allFiles[key], `${key} must include roles/iam.workloadIdentityPoolViewer`).toContain(
        'roles/iam.workloadIdentityPoolViewer',
      );
    }
  });
});
