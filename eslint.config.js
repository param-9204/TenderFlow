import js from '@eslint/js';
import globals from 'globals';
import reactHooks from 'eslint-plugin-react-hooks';
import reactRefresh from 'eslint-plugin-react-refresh';
import tseslint from 'typescript-eslint';

export default tseslint.config(
  { ignores: ['dist', 'node_modules', 'supabase/functions', 'scripts'] },
  {
    extends: [js.configs.recommended, ...tseslint.configs.recommended],
    files: ['**/*.{ts,tsx}'],
    languageOptions: { ecmaVersion: 2022, globals: globals.browser },
    plugins: { 'react-hooks': reactHooks, 'react-refresh': reactRefresh },
    rules: {
      ...reactHooks.configs.recommended.rules,
      'react-refresh/only-export-components': 'off',
      '@typescript-eslint/no-unused-vars': ['error', { argsIgnorePattern: '^_' }],
      // Use shared UI (useConfirm / ConfirmDialog / ReasonDialog / toast) instead of native browser dialogs.
      'no-restricted-globals': ['error', 'alert', 'confirm', 'prompt'],
      'no-restricted-syntax': ['error',
        { selector: "JSXAttribute[name.name='type'][value.value='password']", message: 'Use PasswordInput (show/hide toggle).' }],
      'no-restricted-properties': ['error',
        { object: 'window', property: 'alert', message: 'Use toast from sonner.' },
        { object: 'window', property: 'confirm', message: 'Use useConfirm() from components/ui/confirm.' },
        { object: 'window', property: 'prompt', message: 'Use ReasonDialog or a Dialog form.' }],
    },
  },
);
