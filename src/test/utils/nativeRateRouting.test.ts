import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { audioContextManager } from '../../utils/audioContext';
import { nativeAudioDecoder } from '../../utils/nativeAudioDecoder';
import { decodeStoredAudio } from '../../utils/storedAudio';
import { sessionStorage } from '../../utils/sessionStorage';
import { sessionStorageIndexedDB } from '../../utils/sessionStorageIndexedDB';
import { resampleAudio } from '../../utils/audio';
import { resampleAudioBuffer } from '../../utils/audioBufferConversion';
import { sineWav } from '../fixtures/nativeRateAudio';
import { Blob as NodeBlob, File as NodeFile } from 'node:buffer';
beforeEach(async () => {
  vi.stubGlobal('Blob', NodeBlob);
  vi.stubGlobal('File', NodeFile);
  const Original = globalThis.AudioBuffer as unknown as new (
    c: number,
    l: number,
    r: number,
  ) => AudioBuffer;
  vi.stubGlobal(
    'AudioBuffer',
    class extends Original {
      constructor(o: AudioBufferOptions) {
        super(o.numberOfChannels ?? 1, o.length, o.sampleRate);
      }
    },
  );
  await audioContextManager.closeAudioContext();
  audioContextManager.setFactory({
    createContext: () =>
      ({
        sampleRate: 48000,
        state: 'running',
        close: vi.fn(),
        decodeAudioData: vi.fn(
          async () => new AudioBuffer({ numberOfChannels: 1, length: 48000, sampleRate: 48000 }),
        ),
      }) as unknown as AudioContext,
  });
});
afterEach(async () => {
  vi.restoreAllMocks();
  await audioContextManager.closeAudioContext();
  audioContextManager.setFactory();
  vi.unstubAllGlobals();
});
it.each([
  'stored source',
  'local compatibility',
  'indexed compatibility',
  'file conversion',
] as const)('routes %s through source-rate decoding', async (route) => {
  const bytes = sineWav();
  const decoder = vi.spyOn(nativeAudioDecoder, 'decode');
  expect((await audioContextManager.getAudioContext()).sampleRate).toBe(48000);
  let audio: AudioBuffer;
  if (route === 'stored source')
    audio = await decodeStoredAudio(new Blob([bytes], { type: 'audio/wav' }));
  else if (route === 'local compatibility')
    audio = await sessionStorage.base64ToAudioBuffer(
      btoa(String.fromCharCode(...new Uint8Array(bytes))),
    );
  else if (route === 'indexed compatibility')
    audio = await sessionStorageIndexedDB.arrayBufferToAudioBuffer(bytes);
  else {
    const blob = await resampleAudio(new File([bytes], 'sine.wav'), 44100);
    audio = await decodeStoredAudio(blob);
  }
  expect(decoder).toHaveBeenCalledWith(
    decoder.mock.calls[0][0],
    expect.objectContaining({ sampleRate: 44100, frames: 44100 }),
  );
  expect(new Uint8Array(decoder.mock.calls[0][0])).toEqual(new Uint8Array(bytes));
  expect(audio.sampleRate).toBe(44100);
  expect(audio.length).toBe(44100);
});
it('uses the injectable offline factory for explicit processing conversion', async () => {
  const output = new AudioBuffer({ numberOfChannels: 1, length: 22050, sampleRate: 22050 });
  const offline = vi.fn(
    () =>
      ({
        createBufferSource: () => ({ connect: vi.fn(), start: vi.fn() }),
        startRendering: async () => output,
        destination: {},
      }) as unknown as OfflineAudioContext,
  );
  audioContextManager.setFactory({
    createContext: () => {
      throw new Error('Unexpected device context');
    },
    createOfflineContext: offline,
  });
  const input = new AudioBuffer({ numberOfChannels: 1, length: 44100, sampleRate: 44100 });
  expect(await resampleAudioBuffer(input, 22050)).toBe(output);
  expect(offline).toHaveBeenCalledWith(1, 22050, 22050);
});
