// Repo-wide lint config (lint only — no formatter, so no whole-repo format diff).
// Rules are tuned so the current codebase passes cleanly; tighten incrementally.
import js from '@eslint/js'
import globals from 'globals'
import tseslint from 'typescript-eslint'
import reactHooks from 'eslint-plugin-react-hooks'

export default tseslint.config(
  {
    ignores: [
      '**/node_modules/**',
      '**/dist/**',
      '**/out/**',
      '**/.build/**',
      '**/release/**',
      '**/target/**',
      '**/coverage/**',
      // dryforge skill worktrees/scratch (docs/workbench), not part of this repo's sources
      '**/.dryforge/**',
      'scripts/drivers/**',
      'apps/*/build/**',
      'packages/*/src/vendor/**',
      // the rhwp engine build (tools/build-rhwp-core.mjs): wasm-bindgen glue, kept verbatim
      'vendor/rhwp-core/**',
      // prebuilt HWP 5 OLE2/CFB WASM package (tools/build-hwp5-wasm.mjs): wasm-bindgen glue
      'packages/hwp5-wasm/pkg/**',
      // prebuilt print-layout WASM core (tools/build-print-layout-wasm.mjs): wasm-bindgen glue
      'packages/print-layout/wasm/pkg/**',
      // prebuilt whiteboard WASM engine (tools/build-whiteboard-engine.mjs): wasm-bindgen glue
      'packages/whiteboard-engine/pkg/**',
      // prebuilt image editor WASM engine (tools/build-image-engine.mjs): wasm-bindgen glue
      'packages/image-engine/pkg/**',
      // prebuilt handwriting WASM engine (tools/build-ink-engine.mjs): wasm-bindgen glue
      'packages/ink-engine/pkg/**',
      // Browser-side extractor fragments are function-body slices (top-level
      // return), not modules; they are injected as raw text.
      'packages/html2docx/src/browser/**',
      // rhwp-studio build output (apps/hwp/scripts/build-studio.mjs), git-ignored
      'apps/hwp/public/**',
    ],
  },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    rules: {
      // The codebase interoperates with untyped vendor APIs (Univer, pptxgenjs,
      // Electron IPC payloads); `any` at those boundaries is deliberate.
      '@typescript-eslint/no-explicit-any': 'off',
      '@typescript-eslint/no-unused-vars': [
        'error',
        {
          argsIgnorePattern: '^_',
          varsIgnorePattern: '^_',
          caughtErrors: 'none',
        },
      ],
      // Empty catch = deliberate fail-open; other empty blocks still flagged.
      'no-empty': ['error', { allowEmptyCatch: true }],
    },
  },
  {
    // tsc already checks undefined identifiers with full type info; eslint's
    // no-undef false-positives on TS-only constructs.
    files: ['**/*.{ts,tsx}'],
    rules: {
      'no-undef': 'off',
    },
  },
  {
    // html2docx's generation layer is ported JS under @ts-nocheck until it is
    // typed file by file (packages/html2docx/README.md).
    files: ['packages/html2docx/src/generate.ts', 'packages/html2docx/src/generate/**/*.ts'],
    rules: {
      '@typescript-eslint/ban-ts-comment': 'off',
    },
  },
  {
    // Classic hooks rules only; the React-Compiler rule set (refs, purity,
    // immutability, …) is not adopted yet.
    files: ['**/*.tsx'],
    plugins: { 'react-hooks': reactHooks },
    rules: {
      'react-hooks/rules-of-hooks': 'error',
      'react-hooks/exhaustive-deps': 'warn',
    },
  },
  {
    // Plain JS build/tool scripts run in Node without type info.
    files: ['**/*.{js,mjs,cjs}'],
    languageOptions: {
      globals: { ...globals.node },
    },
    rules: {
      '@typescript-eslint/no-require-imports': 'off',
    },
  },
)
