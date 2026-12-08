import { describe, expect, it, vi } from 'vitest';
import { resolvePwaBuildId } from '../../../scripts/pwa-build-id.ts';

const uuid = '00000000-0000-4000-8000-000000000000';
const pinnedId = `id-${uuid}`;
const generated = (prefix: string) => `${prefix}-10-${uuid}`;

type SuccessCase = {
  name: string;
  env: Record<string, string | undefined>;
  buildId: string;
  pinned: boolean;
};

const successCases: SuccessCase[] = [
  { name: 'unset values use the version', env: {}, buildId: generated('v1.2.3'), pinned: false },
  ...['', '   ', '\n'].map((value) => ({
    name: `blank EXACT ${JSON.stringify(value)} falls through`,
    env: { OPSTUDIO_BUILD_ID_EXACT: value },
    buildId: generated('v1.2.3'),
    pinned: false,
  })),
  {
    name: 'EXACT is trimmed',
    env: { OPSTUDIO_BUILD_ID_EXACT: ` ${pinnedId}\n` },
    buildId: pinnedId,
    pinned: true,
  },
  {
    name: 'build prefix precedes SHA and is trimmed',
    env: { OPSTUDIO_BUILD_ID: ' custom\n', GITHUB_SHA: 'sha' },
    buildId: generated('custom'),
    pinned: false,
  },
  {
    name: 'SHA precedes version and is trimmed',
    env: { GITHUB_SHA: ' sha\n' },
    buildId: generated('sha'),
    pinned: false,
  },
  ...['', '   ', '\n'].map((value) => ({
    name: `blank prefix ${JSON.stringify(value)} falls through to SHA`,
    env: { OPSTUDIO_BUILD_ID: value, GITHUB_SHA: 'sha' },
    buildId: generated('sha'),
    pinned: false,
  })),
  {
    name: 'blank SHA falls through to version',
    env: { GITHUB_SHA: ' \n' },
    buildId: generated('v1.2.3'),
    pinned: false,
  },
  {
    name: 'generated ID sanitises invalid characters and preserves allowed characters',
    env: { OPSTUDIO_BUILD_ID: 'a/b:c ._-' },
    buildId: generated('a-b-c-._-'),
    pinned: false,
  },
  {
    name: 'pinned ID sanitises invalid characters',
    env: { OPSTUDIO_BUILD_ID_EXACT: `a/b:${pinnedId}` },
    buildId: `a-b-${pinnedId}`,
    pinned: true,
  },
  {
    name: 'pinned outside CI wins over generated prefixes',
    env: { OPSTUDIO_BUILD_ID_EXACT: pinnedId, OPSTUDIO_BUILD_ID: 'custom', GITHUB_SHA: 'sha' },
    buildId: pinnedId,
    pinned: true,
  },
  ...['false', '0', ' false\n', ' 0 ', '', '   ', '\n'].map((value) => ({
    name: `CI ${JSON.stringify(value)} is disabled`,
    env: { OPSTUDIO_BUILD_ID_EXACT: pinnedId, CI: value },
    buildId: pinnedId,
    pinned: true,
  })),
  {
    name: 'explicit CI opt-in permits pinning',
    env: { OPSTUDIO_BUILD_ID_EXACT: pinnedId, CI: 'true', OPSTUDIO_ALLOW_PINNED_BUILD_ID: '1' },
    buildId: pinnedId,
    pinned: true,
  },
  {
    name: 'flags and opt-in are trimmed',
    env: {
      OPSTUDIO_BUILD_ID_EXACT: pinnedId,
      GITHUB_ACTIONS: ' true\n',
      OPSTUDIO_ALLOW_PINNED_BUILD_ID: ' 1\n',
    },
    buildId: pinnedId,
    pinned: true,
  },
  {
    name: 'CI without a pin generates an ID',
    env: { CI: 'true' },
    buildId: generated('v1.2.3'),
    pinned: false,
  },
];

describe('resolvePwaBuildId', () => {
  it.each(successCases)('$name', ({ env, buildId, pinned }) => {
    const now = vi.fn(() => 36);
    const nextUuid = vi.fn(() => uuid);
    expect(resolvePwaBuildId(env, '1.2.3', now, nextUuid)).toEqual({ buildId, pinned });
    expect(now).toHaveBeenCalledTimes(pinned ? 0 : 1);
    expect(nextUuid).toHaveBeenCalledTimes(pinned ? 0 : 1);
  });

  it.each([
    { CI: 'true' },
    { GITHUB_ACTIONS: 'true' },
    { CI: ' true\n' },
    { CI: '1' },
    { CI: 'FALSE' },
    { CI: 'false', GITHUB_ACTIONS: 'true' },
    { CI: 'true', OPSTUDIO_ALLOW_PINNED_BUILD_ID: '' },
    { CI: 'true', OPSTUDIO_ALLOW_PINNED_BUILD_ID: ' \n' },
    { CI: 'true', OPSTUDIO_ALLOW_PINNED_BUILD_ID: 'true' },
    { CI: 'true', OPSTUDIO_ALLOW_PINNED_BUILD_ID: '0' },
    { CI: 'true', OPSTUDIO_ALLOW_PINNED_BUILD_ID: '01' },
  ])('rejects pinning without exact opt-in in %j', (env) => {
    const now = vi.fn(() => 36);
    const nextUuid = vi.fn(() => uuid);
    expect(() =>
      resolvePwaBuildId({ ...env, OPSTUDIO_BUILD_ID_EXACT: pinnedId }, '1.2.3', now, nextUuid),
    ).toThrow(
      'A pinned build ID must not be used in CI or deploy builds. Set OPSTUDIO_ALLOW_PINNED_BUILD_ID=1',
    );
    expect(now).not.toHaveBeenCalled();
    expect(nextUuid).not.toHaveBeenCalled();
  });
});
