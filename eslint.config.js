import js from '@eslint/js';

export default [
  {
    plugins: {
      node: { rules: { shebang: { create: () => ({}) } } },
      unicorn: { rules: { 'prefer-top-level-await': { create: () => ({}) } } },
    },
  },
  js.configs.recommended,
  {
    linterOptions: {
      reportUnusedDisableDirectives: 'off',
    },
    languageOptions: {
      globals: {
        console: 'readonly',
        process: 'readonly',
        setTimeout: 'readonly',
        clearTimeout: 'readonly',
        setInterval: 'readonly',
        clearInterval: 'readonly',
        URL: 'readonly',
        window: 'readonly',
        document: 'readonly',
        Event: 'readonly',
      },
    },
    rules: {
      'no-unused-vars': 'off',
      'no-await-in-loop': 'off',
      'no-undef': 'off',
      'no-useless-assignment': 'off',
    },
  },
];
