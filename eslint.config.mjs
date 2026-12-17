import js from '@eslint/js';
import globals from 'globals';

export default [
  { ignores: ['vendor/**', 'node_modules/**', 'dist/**', 'graphify-out/**', 'docs/**', 'src/ui/icons.generated.js'] },
  js.configs.recommended,
  {
    files: ['**/*.js', '**/*.mjs'],
    languageOptions: {
      ecmaVersion: 2023,
      sourceType: 'module',
      globals: { ...globals.browser, ...globals.worker },
    },
    rules: {
      'no-unused-vars': ['error', { args: 'none', caughtErrors: 'none' }],
      'no-control-regex': 'off',
      'no-useless-escape': 'off',
      // Privacy guard: tools never make network requests (the CSP blocks them too).
      'no-restricted-globals': ['error',
        { name: 'fetch', message: 'Tools run offline and never send data: no fetch().' },
        { name: 'XMLHttpRequest', message: 'No network requests.' },
        { name: 'WebSocket', message: 'No network requests.' },
        { name: 'EventSource', message: 'No network requests.' }],
      'no-restricted-properties': ['error',
        { object: 'navigator', property: 'sendBeacon', message: 'No telemetry.' },
        { object: 'window', property: 'eval', message: 'Never execute user input.' }],
      'no-eval': 'error',
      'no-implied-eval': 'error',
      'no-new-func': 'error',
    },
  },
  {
    // Node-side code: build scripts, tests, test runners.
    files: ['scripts/**', 'tests/**', '**/*.test.js', '**/e2e.mjs', 'eslint.config.mjs'],
    languageOptions: { globals: { ...globals.node, ...globals.browser } },
    rules: { 'no-restricted-globals': 'off' },
  },
];
