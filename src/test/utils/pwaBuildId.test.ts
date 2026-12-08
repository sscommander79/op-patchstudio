import { randomUUID } from 'node:crypto';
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
    env: { OPSTUDIO_BUILD_ID_EXACT: ` ${pinnedId}\n`, OPSTUDIO_ALLOW_PINNED_BUILD_ID: '1' },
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
    env: { OPSTUDIO_BUILD_ID_EXACT: `a/b:${pinnedId}`, OPSTUDIO_ALLOW_PINNED_BUILD_ID: '1' },
    buildId: `a-b-${pinnedId}`,
    pinned: true,
  },
  {
    name: 'pin with opt-in wins over generated prefixes',
    env: {
      OPSTUDIO_BUILD_ID_EXACT: pinnedId,
      OPSTUDIO_ALLOW_PINNED_BUILD_ID: '1',
      OPSTUDIO_BUILD_ID: 'custom',
      GITHUB_SHA: 'sha',
    },
    buildId: pinnedId,
    pinned: true,
  },
  {
    name: 'opt-in is trimmed',
    env: { OPSTUDIO_BUILD_ID_EXACT: pinnedId, OPSTUDIO_ALLOW_PINNED_BUILD_ID: ' 1\n' },
    buildId: pinnedId,
    pinned: true,
  },
  {
    name: 'blank EXACT in CI generates an ID',
    env: { OPSTUDIO_BUILD_ID_EXACT: ' \n', CI: 'true' },
    buildId: generated('v1.2.3'),
    pinned: false,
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

  it.each(
    [undefined, 'false', 'true'].flatMap((CI) =>
      [undefined, '', 'true', '0', '01'].map((optIn) => ({
        CI,
        OPSTUDIO_ALLOW_PINNED_BUILD_ID: optIn,
      })),
    ),
  )('rejects pinning without exact opt-in in %j', (env) => {
    const now = vi.fn(() => 36);
    const nextUuid = vi.fn(() => uuid);
    const resolve = () =>
      resolvePwaBuildId({ ...env, OPSTUDIO_BUILD_ID_EXACT: pinnedId }, '1.2.3', now, nextUuid);
    expect(resolve).toThrow(/OPSTUDIO_ALLOW_PINNED_BUILD_ID=1/);
    expect(resolve).toThrow(/OPSTUDIO_BUILD_ID_EXACT/);
    expect(resolve).toThrow(/reproducible-build checks only/);
    expect(now).not.toHaveBeenCalled();
    expect(nextUuid).not.toHaveBeenCalled();
  });

  it.each(['n2-proof', 'id-00000000-0000-1000-8000-000000000000', `id-${uuid}!`])(
    'rejects an opted-in pin without a v4 UUID suffix: %s',
    (pin) => {
      const now = vi.fn(() => 36);
      const nextUuid = vi.fn(() => uuid);
      expect(() =>
        resolvePwaBuildId(
          { OPSTUDIO_BUILD_ID_EXACT: pin, OPSTUDIO_ALLOW_PINNED_BUILD_ID: '1' },
          '1.2.3',
          now,
          nextUuid,
        ),
      ).toThrow(/v4 UUID/);
      expect(now).not.toHaveBeenCalled();
      expect(nextUuid).not.toHaveBeenCalled();
    },
  );

  it('generates an ID compatible with the build verifier using a real UUID', () => {
    const result = resolvePwaBuildId({}, '1.2.3', Date.now, randomUUID);
    // Keep this contract regex aligned with scripts/verify-pwa-build.mjs.
    expect(result.buildId).toMatch(
      /[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i,
    );
    expect(result.pinned).toBe(false);
  });
});
