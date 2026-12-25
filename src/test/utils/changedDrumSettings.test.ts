import { describe, expect, it } from 'vitest';
import type { DrumSample } from '../../context/AppContext';
import { changedKitSettings, changedSoundSettings } from '../../utils/changedDrumSettings';
import { defaultDrumSettings } from '../../utils/defaultSettings';

const sound = {
  isLoaded: true,
  playmode: 'oneshot',
  reverse: false,
  transpose: 0,
  gain: 0,
  pan: 0,
  inPoint: 0.2,
  outPoint: 0.4,
} as DrumSample;

describe('what the closed line counts', () => {
  it('counts each setting of a sound that is not standard, and not its trim', () => {
    expect(changedSoundSettings(sound)).toBe(0);
    expect(changedSoundSettings({ ...sound, playmode: 'gate', pan: -5 })).toBe(2);
    expect(changedSoundSettings({ ...sound, reverse: true, transpose: 1, gain: -1 })).toBe(3);
  });
  it('counts nothing for an empty pad or no pad', () => {
    expect(changedSoundSettings({ ...sound, isLoaded: false, gain: 3 })).toBe(0);
    expect(changedSoundSettings(undefined)).toBe(0);
  });
  it('takes "as in the original" for standard, as a reset of the audio settings sets it', () => {
    expect(changedKitSettings(defaultDrumSettings)).toBe(0);
    expect(
      changedKitSettings({ ...defaultDrumSettings, sampleRate: 0, bitDepth: 0, channels: 0 }),
    ).toBe(0);
  });
  it('counts each setting of the kit, and the level only with normalise', () => {
    const { presetSettings } = defaultDrumSettings;
    expect(changedKitSettings({ ...defaultDrumSettings, normalizeLevel: -3 })).toBe(0);
    expect(
      changedKitSettings({
        ...defaultDrumSettings,
        sampleRate: 22050,
        normalize: true,
        normalizeLevel: -3,
        presetSettings: { ...presetSettings, playmode: 'mono', volume: 50 },
      }),
    ).toBe(5);
    expect(changedKitSettings({ ...defaultDrumSettings, normalize: true })).toBe(1);
  });
});
