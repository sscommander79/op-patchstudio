/**
 * OPSTUDIO_BUILD_ID_EXACT is for reproducible-build checks only.
 * A pinned value must end in a v4 UUID to pass verify:pwa.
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
    const isCi = [env.CI, env.GITHUB_ACTIONS].some((value) => {
      const flag = nonEmptyEnv(value);
      return flag !== undefined && flag !== 'false' && flag !== '0';
    });
    if (isCi && nonEmptyEnv(env.OPSTUDIO_ALLOW_PINNED_BUILD_ID) !== '1') {
      throw new Error(
        'A pinned build ID must not be used in CI or deploy builds. Set OPSTUDIO_ALLOW_PINNED_BUILD_ID=1 only for reproducible-build checks.',
      );
    }
    return { buildId: exactBuildId.replace(/[^a-zA-Z0-9._-]/g, '-'), pinned: true };
  }
  const prefix = nonEmptyEnv(env.OPSTUDIO_BUILD_ID) ?? nonEmptyEnv(env.GITHUB_SHA) ?? `v${version}`;
  return {
    buildId: `${prefix}-${now().toString(36)}-${uuid()}`.replace(/[^a-zA-Z0-9._-]/g, '-'),
    pinned: false,
  };
}
