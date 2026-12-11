import js from '@eslint/js';
import reactHooks from 'eslint-plugin-react-hooks';
import reactRefresh from 'eslint-plugin-react-refresh';
import tseslint from 'typescript-eslint';

export default tseslint.config(
  {
    ignores: ['**/node_modules/**', '**/build/**', '**/dist/**', '**/cli/dist/**'],
  },
  js.configs.recommended,
  // TypeScript files (src + cli/src): previously only tsc saw these, so
  // unused functions/vars and hook bugs in .ts/.tsx never reached the lint
  // gate at all. Curated rather than full tseslint recommended: this
  // codebase uses `any` deliberately (171 sites), and the gate exists to
  // catch unused identifiers and hook-rule violations, not restyle.
  {
    files: ['src/**/*.{ts,tsx}', 'cli/src/**/*.ts'],
    languageOptions: {
      parser: tseslint.parser,
      parserOptions: {
        ecmaFeatures: { jsx: true },
      },
    },
    plugins: {
      '@typescript-eslint': tseslint.plugin,
      'react-hooks': reactHooks,
    },
    rules: {
      ...reactHooks.configs.recommended.rules,
      // Parity with the JS block: unused identifiers warn (do not fail the
      // gate), and no-undef is a TS anti-pattern (the compiler owns it).
      '@typescript-eslint/no-unused-vars': [
        'warn',
        // _-prefixed identifiers are intentional discards (e.g. the
        // pre-push stdin field reader).
        { argsIgnorePattern: '^_', varsIgnorePattern: '^_' },
      ],
      // The base rule (error-level, from js.recommended) cannot parse TS
      // types — the @typescript-eslint variant above replaces it.
      'no-unused-vars': 'off',
      '@typescript-eslint/no-explicit-any': 'off',
      // react-hooks v7 heuristics surfaced by first-time TS coverage of the
      // legacy wizard component: set-state-in-effect (6 sites) and one
      // temporal closure access are genuine hygiene debt that needs a
      // deliberate refactor of infra-setup.tsx, not a gate failure that
      // blocks every unrelated PR. Warn keeps them visible in every run.
      'react-hooks/set-state-in-effect': 'warn',
      'react-hooks/immutability': 'warn',
      '@typescript-eslint/no-var-requires': 'warn',
      'no-undef': 'off',
    },
  },
  {
    files: ['**/*.{js,jsx}'],
    languageOptions: {
      ecmaVersion: 'latest',
      sourceType: 'module',
      parserOptions: {
        ecmaFeatures: {
          jsx: true,
        },
      },
      globals: {
        window: 'readonly',
        document: 'readonly',
        console: 'readonly',
        localStorage: 'readonly',
        fetch: 'readonly',
        URL: 'readonly',
        FormData: 'readonly',
        FileReader: 'readonly',
      },
    },
    plugins: {
      'react-hooks': reactHooks,
      'react-refresh': reactRefresh,
    },
    rules: {
      ...reactHooks.configs.recommended.rules,
      'react-refresh/only-export-components': [
        'warn',
        { allowConstantExport: true },
      ],
      'no-unused-vars': 'warn',
      'no-undef': 'warn',
    },
  },
);
