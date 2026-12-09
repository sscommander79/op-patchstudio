import { afterEach, expect, it, vi } from 'vitest';
import { COOKIE_KEYS, cookieUtils } from '../../utils/cookies';

afterEach(() => {
  cookieUtils.removeCookie(COOKIE_KEYS.LAST_TAB);
  vi.resetModules();
});

it('defaults a persisted Devices tab cookie to the drum workspace', async () => {
  cookieUtils.setCookie(COOKIE_KEYS.LAST_TAB, 'devices', 30);
  vi.resetModules();
  const { initialState } = await import('../../context/AppContext');
  expect(initialState.currentTab).toBe('drum');
});

it('restores a supported persisted multisample tab cookie', async () => {
  cookieUtils.setCookie(COOKIE_KEYS.LAST_TAB, 'multisample', 30);
  vi.resetModules();
  const { initialState } = await import('../../context/AppContext');
  expect(initialState.currentTab).toBe('multisample');
});
