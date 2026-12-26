import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { answerPcmRequest, type PcmReply, type PcmRequest } from '../../audio/processing/kernels';
import { PcmWorkerClient, type PcmWorkerPort } from '../../audio/processing/pcmWorkerClient';
import { prepareAudioImportFiles } from '../../utils/audioImport';
import { audioBufferToAiff } from '../../utils/aiffExport';
import { readAudioMetadata, readAudioMetadataFromArrayBuffer } from '../../utils/audioFormats';
import { audioContextManager } from '../../utils/audioContext';
import {
  decodeAudioAtSourceRate,
  nativeAudioDecoder,
  parseNativeAudioHeader,
} from '../../utils/nativeAudioDecoder';
import { audioBufferToWav } from '../../utils/wavExport';

const seen = vi.hoisted(() => ({
  decodes: [] as { signal?: AbortSignal; bytes: number }[],
  /** Takes the place of the application's own worker client when a test sets it. */
  run: undefined as undefined | ((...args: unknown[]) => Promise<never>),
}));
vi.mock('../../audio/processing/pcmWorkerClient', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../audio/processing/pcmWorkerClient')>();
  const runPcmJob: typeof actual.runPcmJob = (kind, prepare, signal) => {
    if (kind === 'decode') {
      const { bytes } = prepare() as { bytes: ArrayBuffer };
      seen.decodes.push({ signal, bytes: bytes.byteLength });
    }
    return seen.run?.(kind, prepare, signal) ?? actual.runPcmJob(kind, prepare, signal);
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
  seen.run = undefined;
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

  it('reads an AIFF where it is, without a copy of the whole file', async () => {
    const bytes = await (await audioBufferToAiff(tone())).arrayBuffer();
    const before = [...new Uint8Array(bytes)];
    const slice = vi.spyOn(bytes, 'slice');
    const { audioBuffer, fileSize } = await readAudioMetadataFromArrayBuffer(
      bytes,
      'tone.aif',
      bytes.byteLength,
    );
    expect(audioBuffer.length).toBe(500);
    expect(fileSize).toBe(before.length);
    const wholeCopies = slice.mock.results.filter(
      ({ value }) => (value as ArrayBuffer).byteLength === before.length,
    );
    expect(wholeCopies).toHaveLength(0);
    expect([...new Uint8Array(bytes)]).toEqual(before);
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
    const [first, second] = [await file('a.wav'), await file('b.wav')];
    const ports: { port: PcmWorkerPort; received: PcmRequest[]; terminated: boolean }[] = [];
    // The real client and kernels; only the worker thread is played here, and it never answers.
    const client = new PcmWorkerClient(() => {
      const worker = { port: {} as PcmWorkerPort, received: [] as PcmRequest[], terminated: false };
      worker.port = {
        onmessage: null,
        onerror: null,
        onmessageerror: null,
        postMessage: (message, transfer) =>
          worker.received.push(structuredClone(message, { transfer })),
        terminate: () => (worker.terminated = true),
      };
      ports.push(worker);
      setTimeout(() => send(worker.port, { type: 'ready' }), 0);
      return worker.port;
    });
    const send = (port: PcmWorkerPort, data: PcmReply) =>
      port.onmessage?.call(port as never, { data } as MessageEvent);
    seen.run = client.run.bind(client) as typeof seen.run;

    const controller = new AbortController();
    const reads = (['arrayBuffer', 'slice'] as const).map((way) => vi.spyOn(second, way));
    const outcome = prepareAudioImportFiles(
      [record(first, 'a'), record(second, 'b')],
      'drum',
      0,
      'C3',
      controller.signal,
    ).catch((error: unknown) => error);
    await vi.waitFor(() => expect(ports[0]?.received).toHaveLength(1));
    expect(ports[0].received[0].kind).toBe('decode');
    expect(ports[0].terminated).toBe(false);

    controller.abort();
    expect(ports[0].terminated).toBe(true);
    expect(await outcome).toMatchObject({ name: 'AbortError' });
    await new Promise((resolve) => setTimeout(resolve, 20));
    for (const read of reads) expect(read).not.toHaveBeenCalled();
    expect(seen.decodes).toHaveLength(1);
    expect(ports).toHaveLength(1);

    // An independent job, here another import, gets a new worker and its own result.
    const next = prepareAudioImportFiles([record(second, 'b')], 'drum', 0, 'C3');
    await vi.waitFor(() => expect(ports[1]?.received).toHaveLength(1));
    send(ports[1].port, answerPcmRequest(ports[1].received[0]).reply);
    const { assets } = await next;
    expect(assets.map(({ id }) => id)).toEqual(['b']);
    expect(assets[0].audioBuffer.length).toBe(500);
    expect(ports[1].terminated).toBe(false);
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
