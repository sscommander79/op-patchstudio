import { createHash } from 'node:crypto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import JSZip from 'jszip';
import { initialState, type AppState } from '../../context/AppContext';
import { convertAudioFormat } from '../../utils/audio';
import { audioContextManager } from '../../utils/audioContext';
import {
  buildCleanupAction,
  DEFAULT_CLEANUP_OPTIONS,
  type CleanupOptions,
} from '../../utils/audioCleanup';
import { audioBufferToAiff } from '../../utils/aiffExport';
import { audioBufferToWav } from '../../utils/wavExport';
import { nativeAudioDecoder, type NativeAudioHeader } from '../../utils/nativeAudioDecoder';
import { generateDrumPatch, generateMultisamplePatch } from '../../utils/patchGeneration';

/* Digests recorded from the main-thread implementation at 014021c, before any loop moved to the
 * worker. They pin the exact bytes and samples, so a refactor cannot quietly round differently. */

/** Integer generator: the fixture itself must not depend on a platform's Math functions. */
function noise(seed: number) {
  let value = seed >>> 0 || 1;
  return () => {
    value ^= value << 13;
    value >>>= 0;
    value ^= value >>> 17;
    value ^= value << 5;
    value >>>= 0;
    return value;
  };
}
/** Quiet edges, a DC offset and full-scale peaks; `hazards` adds non-finite and overshooting samples. */
function buffer(channels: number, frames: number, sampleRate: number, hazards = false) {
  const audio = new AudioBuffer({ numberOfChannels: channels, length: frames, sampleRate });
  for (let channel = 0; channel < channels; channel++) {
    const next = noise(977 + channel * 31);
    const data = audio.getChannelData(channel);
    for (let frame = 0; frame < frames; frame++) {
      const value = (next() % 2_000_001) / 1_000_000 - 1;
      const edge = frame < 200 + channel * 7 || frame > frames - 150;
      data[frame] = edge ? value / 100_000 : value * 0.9 + 0.05;
    }
    if (hazards) {
      data[300] = Number.NaN;
      data[301] = Number.POSITIVE_INFINITY;
      data[302] = Number.NEGATIVE_INFINITY;
      data[303] = 1.75;
      data[304] = -1.5;
      data[305] = -0;
    }
  }
  return audio;
}
function digest(...parts: (ArrayBufferView | ArrayBuffer | string)[]) {
  const hash = createHash('sha256');
  for (const part of parts)
    hash.update(
      typeof part === 'string'
        ? part
        : ArrayBuffer.isView(part)
          ? new Uint8Array(part.buffer, part.byteOffset, part.byteLength)
          : new Uint8Array(part),
    );
  return hash.digest('hex').slice(0, 24);
}
/** NaN payload bits are not portable between processors; every other bit is. */
function samples(data: Float32Array) {
  const bits = new DataView(new ArrayBuffer(data.length * 4));
  data.forEach((value, i) =>
    Number.isNaN(value) ? bits.setUint32(i * 4, 0x7fc00000) : bits.setFloat32(i * 4, value),
  );
  return bits;
}
const pcm = (audio: AudioBuffer) =>
  digest(
    `${audio.numberOfChannels}/${audio.length}/${audio.sampleRate}`,
    ...Array.from({ length: audio.numberOfChannels }, (_, c) => samples(audio.getChannelData(c))),
  );
const bytesOf = async (blob: Blob) => digest(blob.type, await blob.arrayBuffer());

function project(audioBuffer: AudioBuffer): AppState {
  const sample = {
    ...initialState.drumSamples[0],
    isLoaded: true,
    audioBuffer,
    file: new File(['source'], 'source.wav'),
    name: 'source.wav',
    inPoint: 0.001,
    outPoint: audioBuffer.duration - 0.002,
    originalSampleRate: audioBuffer.sampleRate,
    originalBitDepth: 24,
    originalChannels: audioBuffer.numberOfChannels,
  };
  return {
    ...initialState,
    drumSettings: { ...initialState.drumSettings, presetName: 'Golden' },
    // Looping was on in every project when these numbers were written.
    multisampleSettings: {
      ...initialState.multisampleSettings,
      presetName: 'Golden',
      loopEnabled: true,
    },
    drumSamples: [sample],
    multisampleFiles: [
      {
        ...sample,
        rootNote: 60,
        loopStart: 0.01,
        loopEnd: audioBuffer.duration * 0.7,
        loopCrossfade: { fraction: 0.1 },
      },
    ],
  };
}

beforeEach(async () => {
  await audioContextManager.closeAudioContext();
  // A nearest-frame renderer replaces only the browser's resampler; its input is the real PCM.
  audioContextManager.setFactory({
    createContext: () => new AudioContext(),
    createOfflineContext: (channels, length, sampleRate) => {
      const output = new AudioBuffer({ numberOfChannels: channels, length, sampleRate });
      const source = { buffer: null as AudioBuffer | null, connect: vi.fn(), start: vi.fn() };
      const gains: { gain: { value: number }; connect: () => void }[] = [];
      const node = () => ({ connect: vi.fn() });
      return {
        destination: {},
        createBufferSource: () => source,
        createGain: () => {
          const gain = { gain: { value: 1 }, connect: vi.fn() };
          gains.push(gain);
          return gain;
        },
        createChannelSplitter: node,
        createChannelMerger: node,
        startRendering: async () => {
          const input = source.buffer!;
          for (let channel = 0; channel < channels; channel++) {
            const from = input.getChannelData(Math.min(channel, input.numberOfChannels - 1));
            const to = output.getChannelData(channel);
            for (let i = 0; i < length; i++)
              to[i] =
                from[Math.min(from.length - 1, Math.floor((i * input.sampleRate) / sampleRate))] *
                gains[0].gain.value;
          }
          return output;
        },
      } as unknown as OfflineAudioContext;
    },
  });
});
afterEach(async () => {
  await audioContextManager.closeAudioContext();
  audioContextManager.setFactory();
});

describe('golden output of the per-sample loops', () => {
  it('cleanup', () => {
    const variants: Partial<CleanupOptions>[] = [
      {},
      { trim: false, removeDc: true },
      { preRollMs: 0, fadeInMs: 3, fadeOutMs: 4 },
      { fadeInMs: 0.02, fadeOutMs: 500, curve: 'equal-power', removeDc: true },
      { thresholdDb: -160, trim: true, fadeInMs: 1, removeDc: true },
    ];
    const results: Record<string, string> = {};
    for (const channels of [1, 2])
      for (const instrument of ['drum', 'multisample'] as const)
        variants.forEach((variant, index) => {
          const state = project(buffer(channels, 3000, 44100));
          const action = buildCleanupAction(state, instrument, [0], {
            ...DEFAULT_CLEANUP_OPTIONS,
            ...variant,
          });
          if (action.type !== 'BATCH_EDIT') throw new Error('Expected one batch');
          const [edit] = action.payload;
          if (edit.type !== 'UPDATE_DRUM_SAMPLE' && edit.type !== 'UPDATE_MULTISAMPLE_FILE')
            throw new Error('Expected a sample update');
          const { audioBuffer, ...markers } = edit.payload.updates;
          results[`${instrument} ${channels}ch #${index}`] =
            `${pcm(audioBuffer!)} ${digest(JSON.stringify(markers))}`;
        });
    expect(results).toMatchInlineSnapshot(`
      {
        "drum 1ch #0": "8ed3a34464cbc8604d4fe1b2 6fdf63a627edf7b84d8ea9cb",
        "drum 1ch #1": "9b52bb25183d37c36bc49aa7 edee5f23d55a10280f2ab4cc",
        "drum 1ch #2": "f020b386938900b8fa1a5813 8c1eb472af419798e0d5d012",
        "drum 1ch #3": "2a1179c2c9842bfd7872e5e3 6fdf63a627edf7b84d8ea9cb",
        "drum 1ch #4": "44b63dad3dd9fbfb18282c60 edee5f23d55a10280f2ab4cc",
        "drum 2ch #0": "746b311e5fe5d6141c2f77fa 6fdf63a627edf7b84d8ea9cb",
        "drum 2ch #1": "7147e4a8f773152d0dc2c702 edee5f23d55a10280f2ab4cc",
        "drum 2ch #2": "af0ccfe302371201e8bb2177 8c1eb472af419798e0d5d012",
        "drum 2ch #3": "57f3af0202b978f478e91027 6fdf63a627edf7b84d8ea9cb",
        "drum 2ch #4": "9be344218d8ee02a99dc048a edee5f23d55a10280f2ab4cc",
        "multisample 1ch #0": "8ed3a34464cbc8604d4fe1b2 0e8bd13f6bb2bab1736ff563",
        "multisample 1ch #1": "9b52bb25183d37c36bc49aa7 39f98e82fab824ca8602ca88",
        "multisample 1ch #2": "f020b386938900b8fa1a5813 89359a85bb6cb95a55ad8f6f",
        "multisample 1ch #3": "2a1179c2c9842bfd7872e5e3 0e8bd13f6bb2bab1736ff563",
        "multisample 1ch #4": "44b63dad3dd9fbfb18282c60 39f98e82fab824ca8602ca88",
        "multisample 2ch #0": "746b311e5fe5d6141c2f77fa 0e8bd13f6bb2bab1736ff563",
        "multisample 2ch #1": "7147e4a8f773152d0dc2c702 39f98e82fab824ca8602ca88",
        "multisample 2ch #2": "af0ccfe302371201e8bb2177 89359a85bb6cb95a55ad8f6f",
        "multisample 2ch #3": "57f3af0202b978f478e91027 0e8bd13f6bb2bab1736ff563",
        "multisample 2ch #4": "9be344218d8ee02a99dc048a 39f98e82fab824ca8602ca88",
      }
    `);
  });

  it('WAV encoding', async () => {
    const results: Record<string, string> = {};
    for (const channels of [1, 2])
      for (const depth of [8, 12, 16, 24]) {
        const audio = buffer(channels, 1501, 22050, true);
        results[`${channels}ch ${depth}`] = await bytesOf(await audioBufferToWav(audio, depth));
        results[`${channels}ch ${depth} looped`] = await bytesOf(
          await audioBufferToWav(audio, depth, { rootNote: 61, loopStart: 40, loopEnd: 1400 }),
        );
      }
    results['stereo to mono'] = await bytesOf(
      await audioBufferToWav(buffer(2, 1501, 22050, true), 16, { channels: 1 }),
    );
    expect(results).toMatchInlineSnapshot(`
      {
        "1ch 12": "7217f337d0ea009b977f9d1c",
        "1ch 12 looped": "ea9ba007477072adf0a2db7f",
        "1ch 16": "8e6ab9689e27174be3991c85",
        "1ch 16 looped": "031a11c1b4085acab05f38a1",
        "1ch 24": "bb508cea59d813f525ae8954",
        "1ch 24 looped": "05af5f4ce2512f8320c705a5",
        "1ch 8": "567d74baccb0f4177df022dc",
        "1ch 8 looped": "b510ddf2cd98601adf0a8cb9",
        "2ch 12": "c4769b13f67de65f76b46a3b",
        "2ch 12 looped": "3abdb1eef4e361aa89ef7849",
        "2ch 16": "eddfdaba16a50a86ac330d2b",
        "2ch 16 looped": "403631bd97c52fe78ad75357",
        "2ch 24": "3430580a427721920f362a67",
        "2ch 24 looped": "f3db707376875dbce2af1e95",
        "2ch 8": "556cccbdedc35484a4f94854",
        "2ch 8 looped": "3e032742e0b9e681b2b3156f",
        "stereo to mono": "b0e67db6c5c0226b876fdbdc",
      }
    `);
  });

  it('AIFF encoding', async () => {
    const results: Record<string, string> = {};
    for (const channels of [1, 2])
      for (const [bitDepth, isFloat] of [
        [8, false],
        [12, false],
        [16, false],
        [24, false],
        [32, false],
        [32, true],
        [64, true],
      ] as const) {
        const audio = buffer(channels, 1501, 22050, true);
        const name = `${channels}ch ${bitDepth}${isFloat ? 'f' : ''}`;
        results[name] = await bytesOf(await audioBufferToAiff(audio, { bitDepth, isFloat }));
        results[`${name} looped`] = await bytesOf(
          await audioBufferToAiff(audio, {
            bitDepth,
            isFloat,
            rootNote: 61,
            loopStart: 40,
            loopEnd: 1400,
          }),
        );
      }
    expect(results).toMatchInlineSnapshot(`
      {
        "1ch 12": "8639f497ebae05e19c947cc7",
        "1ch 12 looped": "6746ccd4e9630811a374dd37",
        "1ch 16": "5fe3c9e44c60e82edb65879c",
        "1ch 16 looped": "2f5ba13836c1835ef6b10b73",
        "1ch 24": "ce0a95ffe3168e53c38b77f2",
        "1ch 24 looped": "489f6bba4161a271381c4e7a",
        "1ch 32": "87f94accaeeb2852032014d4",
        "1ch 32 looped": "207ee84b92737fa2054c24f5",
        "1ch 32f": "9c8d7ae09a6126ce5f247e69",
        "1ch 32f looped": "8048b2223522239c85fa0df5",
        "1ch 64f": "3f9372c70c4c534ff91c4499",
        "1ch 64f looped": "26895b8afea01c1ffc7ab75c",
        "1ch 8": "8aceb22e060160f313138aa9",
        "1ch 8 looped": "39e52719fef2e37f86bc8cf4",
        "2ch 12": "7d53de2491d01f57028ba20e",
        "2ch 12 looped": "05d991946b55f1e2e7621df3",
        "2ch 16": "e427188587eeda87be1af7ea",
        "2ch 16 looped": "568dec0bfc80a4ad708f9122",
        "2ch 24": "6dd4338b55bc2399e834f31f",
        "2ch 24 looped": "cb86325fc7c5597231260a79",
        "2ch 32": "05b1bc57b19f25b172ad0d5f",
        "2ch 32 looped": "4d2bd9cb4a004ac0c965007e",
        "2ch 32f": "2da2a4d8b7cec2ad9f56e295",
        "2ch 32f looped": "79ab3b80b349156c6a60cc0a",
        "2ch 64f": "730af1c7f6e71eb7e9b20f30",
        "2ch 64f looped": "cbfea44e1a14b8ccb9159674",
        "2ch 8": "14f7a109ed61120a8130e01c",
        "2ch 8 looped": "233b664acf8763df129af91d",
      }
    `);
  });

  it('conversion before and after the browser renderer', async () => {
    const results: Record<string, string> = {};
    for (const channels of [1, 2])
      for (const [name, options] of Object.entries({
        plain: {},
        rate: { sampleRate: 11025 },
        mono: { channels: 1 },
        normalised: { normalize: true, normalizeLevel: -1.5, gain: 2 },
        cut: { cutAtLoopEnd: true, loopEnd: 900 },
        all: {
          sampleRate: 11025,
          channels: 1,
          normalize: true,
          normalizeLevel: -6,
          cutAtLoopEnd: true,
          loopEnd: 900,
        },
      }))
        for (const hazards of [false, true])
          results[`${channels}ch ${name}${hazards ? ' hazards' : ''}`] = pcm(
            await convertAudioFormat(buffer(channels, 2000, 22050, hazards), options),
          );
    expect(results).toMatchInlineSnapshot(`
      {
        "1ch all": "cc04e693f0c6040061bf0678",
        "1ch all hazards": "0e657ad4fc7d7edbb33cf69f",
        "1ch cut": "e8e5b0883ebbf3408de3d823",
        "1ch cut hazards": "33b90e67bab8d9a260410d67",
        "1ch mono": "0050327d8ce372977f8cf801",
        "1ch mono hazards": "ca434bf189a5687453739b5b",
        "1ch normalised": "b0d29653cf6daf77d3ff5dc5",
        "1ch normalised hazards": "dee519e700a864316cb278bb",
        "1ch plain": "0050327d8ce372977f8cf801",
        "1ch plain hazards": "ca434bf189a5687453739b5b",
        "1ch rate": "25b367fd0f40308a3a74ccc0",
        "1ch rate hazards": "40198025f2469ed985068512",
        "2ch all": "5f395dafb58240c502aaae47",
        "2ch all hazards": "2018f03705b43340c9f63ebe",
        "2ch cut": "fc2dce6357adf16c1593f705",
        "2ch cut hazards": "6212f24fc7cb8d4d973167a6",
        "2ch mono": "9733b139fd16319dfd5aef16",
        "2ch mono hazards": "cc7e9bb5878faeab6498e325",
        "2ch normalised": "7a66e110e2df33adff200ab0",
        "2ch normalised hazards": "af6e7b161287935ad1cdaba3",
        "2ch plain": "86cc0c095a2da16ca11b8e9f",
        "2ch plain hazards": "3b70b268dcbc6c8e27f89ade",
        "2ch rate": "0812f2803ebf6a4b1bfc30b1",
        "2ch rate hazards": "b9c8650172df138bb2d3e448",
      }
    `);
  });

  it('PCM decoding', async () => {
    const results: Record<string, string> = {};
    const random = noise(4242);
    const bytes = Uint8Array.from({ length: 40_000 }, () => random() & 0xff).buffer;
    for (const [bitDepth, encoding] of [
      [8, 'pcm'],
      [16, 'pcm'],
      [24, 'pcm'],
      [32, 'pcm'],
      [32, 'float'],
      [64, 'float'],
    ] as const)
      for (const littleEndian of [true, false])
        for (const padding of [undefined, 3]) {
          const channels = 2,
            width = bitDepth / 8;
          const header: NativeAudioHeader = {
            sampleRate: 48000,
            channels,
            frames: 1000,
            bitDepth,
            dataOffset: 44,
            dataLength: 40_000 - 44,
            littleEndian,
            unsigned8: littleEndian,
            encoding,
            blockAlign: padding && channels * width + padding,
          };
          const { channelData } = await nativeAudioDecoder.decode(bytes, header);
          results[
            `${bitDepth}${encoding === 'float' ? 'f' : ''} ${littleEndian ? 'LE' : 'BE'}${padding ? ' padded' : ''}`
          ] = digest(...channelData.map(samples));
        }
    expect(results).toMatchInlineSnapshot(`
      {
        "16 BE": "e4fe62f683c1bd182e01600b",
        "16 BE padded": "9ccac1a3a546088b7a3d0ad5",
        "16 LE": "d4cdb9729ab5f6932caacc77",
        "16 LE padded": "5627fd3a15cc781343d984ad",
        "24 BE": "0c3c6f25338560838d0bf6b7",
        "24 BE padded": "26b048a4390bf4f308f2958e",
        "24 LE": "d087e5549b8adce66aded913",
        "24 LE padded": "7330366259d9f8c6133a14f9",
        "32 BE": "d3de41501a7b8294c1d62ce9",
        "32 BE padded": "9f87b0ed5e39d92a6cd49ef3",
        "32 LE": "1c3b81a95863d7b3dc03940b",
        "32 LE padded": "0d3a7a02552b890bd2ff0c0c",
        "32f BE": "9c46d26da51d0ce7dd266660",
        "32f BE padded": "c17b9f658428235d029e0a08",
        "32f LE": "b1ebc2e602313c9670161042",
        "32f LE padded": "df57bfc8c32a78800c5c1b42",
        "64f BE": "7cb4b03f8c92bf98e9cb52ba",
        "64f BE padded": "20113a831c80c0efd06d91ee",
        "64f LE": "3926a4fad43fed1fe6cd1189",
        "64f LE padded": "4b8a48da765683e4df4aabe8",
        "8 BE": "9af3af31285afb3c591b45d6",
        "8 BE padded": "4578fd138f6217220ed13c5f",
        "8 LE": "aef01068f27bd34497e4b95f",
        "8 LE padded": "e6dc8088540283e08168ac7e",
      }
    `);
  });

  it('complete generated presets', async () => {
    const results: Record<string, string> = {};
    const state = project(buffer(2, 6000, 44100, true));
    for (const format of ['wav', 'aiff'] as const)
      for (const [rate, depth, channels] of [
        [undefined, undefined, 'keep'],
        [22050, 16, 'keep'],
        [11025, 8, 'mono'],
      ] as const)
        for (const instrument of ['drum', 'multisample'] as const) {
          const blob =
            instrument === 'drum'
              ? await generateDrumPatch(state, 'Golden', rate, depth, channels, format)
              : await generateMultisamplePatch(state, 'Golden', rate, depth, channels, 0, format);
          const zip = await JSZip.loadAsync(await blob.arrayBuffer());
          const entries = Object.values(zip.files).sort((a, b) => a.name.localeCompare(b.name));
          results[`${instrument} ${format} ${rate}/${depth}/${channels}`] = digest(
            ...(
              await Promise.all(
                entries.map(async (entry) => [entry.name, await entry.async('uint8array')]),
              )
            ).flat(),
          );
        }
    expect(results).toMatchInlineSnapshot(`
      {
        "drum aiff 11025/8/mono": "3b5e294a202d8f59d9e432f8",
        "drum aiff 22050/16/keep": "b369916c1b2c1b40f3dc1d95",
        "drum aiff undefined/undefined/keep": "80a334ca2de873283d8161af",
        "drum wav 11025/8/mono": "4adc59f1eafeb354c4acc431",
        "drum wav 22050/16/keep": "e6ab5d8c13443d8a5b292dc3",
        "drum wav undefined/undefined/keep": "fd5104893034c96171e2ab0f",
        "multisample aiff 11025/8/mono": "30b0d0fdf9c4d612d20ee1bf",
        "multisample aiff 22050/16/keep": "1b1f3f6bd17fadc447e21674",
        "multisample aiff undefined/undefined/keep": "eb9bea4430baf850d499d892",
        "multisample wav 11025/8/mono": "066297bbbe694549413932af",
        "multisample wav 22050/16/keep": "c51cb2d054620a69da14df2a",
        "multisample wav undefined/undefined/keep": "b6586f2297b80dd9b4c97c61",
      }
    `);
  });
});
