import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { prepareAudioImportFiles } from '../../utils/audioImport';
import { audioBufferToAiff } from '../../utils/aiffExport';
import { readAudioMetadata } from '../../utils/audioFormats';
import { audioContextManager } from '../../utils/audioContext';
import {
  decodeAudioAtSourceRate,
  nativeAudioDecoder,
  parseNativeAudioHeader,
} from '../../utils/nativeAudioDecoder';
import { audioBufferToWav } from '../../utils/wavExport';

const seen = vi.hoisted(() => ({
  decodes: [] as { signal?: AbortSignal; bytes: number }[],
  onDecode: undefined as (() => void) | undefined,
}));
vi.mock('../../audio/processing/pcmWorkerClient', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../audio/processing/pcmWorkerClient')>();
  const runPcmJob: typeof actual.runPcmJob = (kind, prepare, signal) => {
    if (kind === 'decode') {
      const { bytes } = prepare() as { bytes: ArrayBuffer };
      seen.decodes.push({ signal, bytes: bytes.byteLength });
      seen.onDecode?.();
    }
    return actual.runPcmJob(kind, prepare, signal);
  };
  return { ...actual, runPcmJob };
});

function tone() {
  const audio = new AudioBuffer({ numberOfChannels: 2, length: 500, sampleRate: 44100 });
  audio.getChannelData(0).forEach((_, i, data) => (data[i] = Math.sin(i / 9) * 0.5));
  audio.getChannelData(1).forEach((_, i, data) => (data[i] = Math.cos(i / 7) * 0.5));
  return audio;
}
const file = async (name = 'tone-C4.wav') =>
  new File([await audioBufferToWav(tone(), 16, { rootNote: 60 })], name);
const record = (value: File, id: string) => ({ id, path: value.name, file: value });

beforeEach(() => {
  seen.decodes = [];
  seen.onDecode = undefined;
});
afterEach(async () => {
  vi.restoreAllMocks();
  await audioContextManager.closeAudioContext();
});

describe('decode jobs', () => {
  it('sends only the sample data and leaves the file bytes attached and unchanged', async () => {
    for (const blob of [await audioBufferToWav(tone(), 24), await audioBufferToAiff(tone())]) {
      const bytes = await blob.arrayBuffer();
      const before = [...new Uint8Array(bytes)];
      const header = parseNativeAudioHeader(bytes);
      const audio = await decodeAudioAtSourceRate(bytes, header);
      expect(audio.length).toBe(500);
      expect(seen.decodes.at(-1)!.bytes).toBe((500 * 2 * header.bitDepth) / 8);
      expect([...new Uint8Array(bytes)]).toEqual(before);
    }
  });

  it('keeps the complete source for the resampled fallback after a native decode failed', async () => {
    const bytes = await (await file()).arrayBuffer();
    const size = bytes.byteLength;
    const header = parseNativeAudioHeader(bytes);
    const decode = nativeAudioDecoder.decode;
    vi.spyOn(nativeAudioDecoder, 'decode').mockImplementation(async (...args) => ({
      ...(await decode(...args)),
      sampleRate: 12345,
    }));
    const context = await audioContextManager.getAudioContext();
    const fallback = vi.spyOn(context, 'decodeAudioData');
    await decodeAudioAtSourceRate(bytes, header, true);
    expect(fallback.mock.calls[0][0].byteLength).toBe(size);
    expect(bytes.byteLength).toBe(size);
  });

  it('hands the import signal to the decode job for WAV and AIFF', async () => {
    const { signal } = new AbortController();
    await readAudioMetadata(await file(), 'C3', false, signal);
    await readAudioMetadata(
      new File([await audioBufferToAiff(tone())], 'tone.aif'),
      'C3',
      false,
      signal,
    );
    expect(seen.decodes.map((job) => job.signal)).toEqual([signal, signal]);
  });

  it('cancelling an import stops the running decode and reads no further file', async () => {
    const controller = new AbortController();
    seen.onDecode = () => controller.abort();
    const records = [record(await file('a.wav'), 'a'), record(await file('b.wav'), 'b')];
    await expect(
      prepareAudioImportFiles(records, 'drum', 0, 'C3', controller.signal),
    ).rejects.toMatchObject({ name: 'AbortError' });
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(seen.decodes).toHaveLength(1);
    expect(seen.decodes[0].signal).toBe(controller.signal);
  });

  it('an aborted native decode never turns into a resampled import', async () => {
    const bytes = await (await file()).arrayBuffer();
    const context = await audioContextManager.getAudioContext();
    const fallback = vi.spyOn(context, 'decodeAudioData');
    await expect(
      decodeAudioAtSourceRate(bytes, parseNativeAudioHeader(bytes), true, AbortSignal.abort()),
    ).rejects.toMatchObject({ name: 'AbortError' });
    expect(fallback).not.toHaveBeenCalled();
  });
});
