import js from '@eslint/js'
import globals from 'globals'
import reactHooks from 'eslint-plugin-react-hooks'
import reactRefresh from 'eslint-plugin-react-refresh'
import tseslint from 'typescript-eslint'
import { globalIgnores } from 'eslint/config'

export default tseslint.config([
  globalIgnores(['dist']),
  {
    files: ['**/*.{ts,tsx}'],
    extends: [
      js.configs.recommended,
      tseslint.configs.recommended,
      reactRefresh.configs.vite,
    ],
    languageOptions: {
      ecmaVersion: 2020,
      globals: globals.browser,
    },
    plugins: {
      'react-hooks': reactHooks,
    },
    rules: {
      'react-hooks/rules-of-hooks': 'error',
      'react-hooks/exhaustive-deps': 'error',
      '@typescript-eslint/no-unused-vars': ['error', {
        argsIgnorePattern: '^_',
        caughtErrorsIgnorePattern: '^_',
        varsIgnorePattern: '^_',
      }],
      'react-refresh/only-export-components': ['error', {
        allowConstantExport: true,
        allowExportNames: [
          'appReducer', 'initialState', 'useAppContext', 'useProjectHistory',
          'triggerRotateOverlay', 'hideRotateOverlay', 'registerOverlayControl',
          'getOrganizeModeLabel', 'getOrganizeModeLabelFull',
          'useDrumSampleSettingsKeyboard',
        ],
      }],
    },
  },
  {
    files: ['src/**/*.{ts,tsx,js}'],
    rules: {
      'no-console': ['error', { allow: ['warn', 'error'] }],
    },
  },
  {
    // This test verifies the absence of install-prompt console logging.
    files: ['src/test/components/PWAInstallPrompt.test.tsx'],
    rules: { 'no-console': ['error', { allow: ['log', 'warn', 'error'] }] },
  },
  {
    // Storage stress diagnostics intentionally print measurements for the test operator.
    files: ['src/test/utils/libraryStorageHardening.test.ts'],
    rules: { 'no-console': ['error', { allow: ['info', 'warn', 'error'] }] },
  },
])
