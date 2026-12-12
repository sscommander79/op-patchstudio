/**
 * OPSTUDIO_BUILD_ID_EXACT is for reproducible-build checks only.
 * The pin requires OPSTUDIO_ALLOW_PINNED_BUILD_ID=1 and must end in a v4 UUID.
 * Keep this module free of Node/DOM APIs, because the app tsconfig type-checks it through the unit test.
 */
export function resolvePwaBuildId(
  env: Record<string, string | undefined>,
  version: string,
  now: () => number,
  uuid: () => string,
): { buildId: string; pinned: boolean } {
  const nonEmptyEnv = (value: string | undefined) => value?.trim() || undefined;
  const exactBuildId = nonEmptyEnv(env.OPSTUDIO_BUILD_ID_EXACT);
  if (exactBuildId) {
    if (nonEmptyEnv(env.OPSTUDIO_ALLOW_PINNED_BUILD_ID) !== '1') {
      throw new Error(
        'OPSTUDIO_BUILD_ID_EXACT requires OPSTUDIO_ALLOW_PINNED_BUILD_ID=1; the pin is for reproducible-build checks only.',
      );
    }
    const buildId = exactBuildId.replace(/[^a-zA-Z0-9._-]/g, '-');
    if (!/[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(buildId)) {
      throw new Error('OPSTUDIO_BUILD_ID_EXACT pin must end in a v4 UUID.');
    }
    return { buildId, pinned: true };
  }
  const prefix = nonEmptyEnv(env.OPSTUDIO_BUILD_ID) ?? nonEmptyEnv(env.GITHUB_SHA) ?? `v${version}`;
  return {
    buildId: `${prefix}-${now().toString(36)}-${uuid()}`.replace(/[^a-zA-Z0-9._-]/g, '-'),
    pinned: false,
  };
}
