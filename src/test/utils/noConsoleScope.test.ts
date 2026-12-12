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
  it('rejects unrelated info logging in the storage stress test', async () => {
    const [result] = await eslint.lintText('console.info("unexpected");', {
      filePath: 'src/test/utils/libraryStorageHardening.test.ts',
    });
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

it.each(['playwright-report', 'test-results', 'coverage', 'dev-dist', 'output'])(
  'ignores generated console output under %s',
  async (folder) => {
    const filePath = `${folder}/assets/trace.js`;
    const [result] = await eslint.lintText('console.log("generated");', { filePath });
    expect(result.messages.some((message) => message.ruleId === 'no-console')).toBe(false);
    expect(await eslint.isPathIgnored(filePath)).toBe(true);
  },
);
