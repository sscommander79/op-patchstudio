import { describe, expect, it } from 'vitest';
import { ESLint } from 'eslint';

const eslint = new ESLint();
describe('no-console policy', () => {
  it.each([
    'src/example.ts',
    'tests/e2e/example.spec.ts',
    'vite.config.ts',
    'eslint.config.js',
    'src/test/components/PWAInstallPrompt.test.tsx',
  ])('rejects ordinary logging in %s', async (filePath) => {
    const [result] = await eslint.lintText('console.log("unexpected");', { filePath });
    expect(result.messages.some((message) => message.ruleId === 'no-console')).toBe(true);
  });
  it('allows CLI output under scripts and warnings/errors elsewhere', async () => {
    for (const [filePath, code] of [
      ['scripts/example.mjs', 'console.log("CLI output");'],
      ['tests/e2e/example.spec.ts', 'console.warn("diagnostic"); console.error("failure");'],
    ]) {
      const [result] = await eslint.lintText(code, { filePath });
      expect(result.messages.filter((message) => message.ruleId === 'no-console')).toEqual([]);
    }
  });
});
