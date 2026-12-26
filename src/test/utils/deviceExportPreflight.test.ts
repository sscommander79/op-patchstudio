import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { initialState, type DrumSample } from '../../context/AppContext';
import { buildDeviceExportPreflight } from '../../utils/deviceExportPreflight';
import { measureExportAudioBytes } from '../../utils/fitToSize';
import { generateDrumPatch } from '../../utils/patchGeneration';
import { audioContextManager } from '../../utils/audioContext';
import JSZip from 'jszip';

function audio(frames: number, sampleRate = 44100) {
  return new AudioBuffer({ numberOfChannels: 1, length: frames, sampleRate });
}

function loaded(name: string, frames: number, assignedKey: number | undefined): DrumSample {
  const audioBuffer = audio(frames);
  return {
    ...initialState.drumSamples[0],
    name,
    file: new File(['x'], `${name}.wav`, { type: 'audio/wav' }),
    audioBuffer,
    isLoaded: true,
    isAssigned: assignedKey !== undefined,
    assignedKey,
    inPoint: 0,
    outPoint: audioBuffer.duration,
    originalBitDepth: 16,
    originalSampleRate: 44100,
    originalChannels: 1,
    fileSize: 1,
    duration: audioBuffer.duration,
  };
}

describe('device export preflight', () => {
  it('defaults a drum export to mapped audio and reports retained exclusions', () => {
    const state = {
      ...initialState,
      drumSettings: {
        ...initialState.drumSettings,
        presetName: 'My Kit',
        sampleRate: 44100,
        bitDepth: 16,
        channels: 1,
      },
      drumSamples: [
        loaded('kick', 4410, 0),
        ...initialState.drumSamples.slice(1, 24),
        loaded('source', 22050, undefined),
      ],
    };

    const plan = buildDeviceExportPreflight(state, 'drum', false);

    expect(plan.mappedCount).toBe(1);
    expect(plan.unassignedCount).toBe(1);
    expect(plan.includedCount).toBe(1);
    expect(plan.omittedCount).toBe(1);
    expect(plan.errors).toEqual([]);
    expect(plan.formatSummary).toBe('WAV · 44.1 kHz · 16-bit · mono');
  });

  it('tells the float sounds in one line, and names only those that lose something', () => {
    const float = (name: string, key: number, values: number[], bits = 32) => {
      const sample = loaded(name, 4410, key);
      sample.audioBuffer!.copyToChannel(Float32Array.from(values), 0);
      return { ...sample, isFloat: true, originalBitDepth: bits };
    };
    const kit = (...drumSamples: DrumSample[]) => ({
      ...initialState,
      drumSettings: { ...initialState.drumSettings, presetName: 'Kit', bitDepth: 16 },
      drumSamples,
    });
    const sounds = [float('kick', 0, [0.5]), float('snare', 1, [2, -2]), float('hat', 2, [NaN])];
    expect(buildDeviceExportPreflight(kit(...sounds), 'drum').warnings).toEqual([
      '3 sounds are 32-bit float and are changed to 16-bit. Too loud in places, which can distort: snare (2 values). Broken values, which become silence: hat (1 value).',
    ]);
    expect(
      buildDeviceExportPreflight(kit(sounds[0], float('tom', 1, [0], 64)), 'drum').warnings,
    ).toEqual(['2 sounds are float and are changed to 16-bit.']);
  });

  it('reads float audio once, however often the name changes', () => {
    const kick = { ...loaded('kick', 4410, 0), isFloat: true, originalBitDepth: 32 };
    kick.audioBuffer!.copyToChannel(Float32Array.of(2, NaN), 0);
    const state = {
      ...initialState,
      drumSettings: { ...initialState.drumSettings, bitDepth: 16 },
      drumSamples: [kick],
    };
    const reads = vi.spyOn(kick.audioBuffer!, 'getChannelData');
    const plans = ['K', 'Ki', 'Kit', 'Kit ', 'Kit 2'].map((name) =>
      buildDeviceExportPreflight(state, 'drum', false, name),
    );
    expect(plans.map(({ name }) => name)).toEqual(['K', 'Ki', 'Kit', 'Kit', 'Kit 2']);
    for (const { warnings } of plans)
      expect(warnings).toEqual([
        '1 sound is 32-bit float and is changed to 16-bit. Too loud in places, which can distort: kick (1 value). Broken values, which become silence: kick (1 value).',
      ]);
    expect(reads).toHaveBeenCalledTimes(1);
  });

  it('includes retained audio only after explicit opt in and warns with trim or slice guidance', () => {
    const state = {
      ...initialState,
      drumSettings: { ...initialState.drumSettings, presetName: 'Long Kit' },
      drumSamples: [
        loaded('kick', 4410, 0),
        ...initialState.drumSamples.slice(1, 24),
        loaded('long-source', 44100 * 21, undefined),
      ],
    };

    const mapped = buildDeviceExportPreflight(state, 'drum', false);
    const all = buildDeviceExportPreflight(state, 'drum', true);

    expect(mapped.warnings.join(' ')).not.toMatch(/long-source/);
    expect(all.includedCount).toBe(2);
    expect(all.warnings.join(' ')).toMatch(/long-source.*20 seconds.*trim or slice/i);
  });

  it('uses the normalized playable range for the 20 second limit and legacy physical mapping semantics', () => {
    const legacy = loaded('legacy', 44100 * 21, undefined);
    legacy.isAssigned = true;
    legacy.outPoint = 10;
    const state = {
      ...initialState,
      drumSettings: { ...initialState.drumSettings, presetName: 'Legacy' },
      drumSamples: [legacy, ...initialState.drumSamples.slice(1)],
    };

    const plan = buildDeviceExportPreflight(state, 'drum', false);

    expect(plan.mappedCount).toBe(1);
    expect(plan.warnings.join(' ')).not.toMatch(/20 seconds/);
    expect(plan.estimatedBytes).toBeGreaterThan(44100 * 20 * 2);
    expect(plan.sizeBasis).toMatch(/each sound file as a whole, also what the trim leaves out/);
  });

  it('blocks blank names, unassigned-only drum projects and invalid source dimensions', () => {
    const invalid = loaded('broken', 4410, undefined);
    invalid.audioBuffer = null as unknown as AudioBuffer;
    const state = { ...initialState, drumSamples: [...initialState.drumSamples, invalid] };

    const plan = buildDeviceExportPreflight(state, 'drum', false);

    expect(plan.errors).toContain('Give the preset a name.');
    expect(plan.errors).toContain('Put at least one sound on a pad.');
    expect(plan.errors.join(' ')).toMatch(/broken.*audio data/i);
  });

  it('names any explicit target rate and reports preserve-mode decoded fallbacks truthfully', () => {
    const compressed = loaded('compressed', 4800, 0);
    compressed.audioBuffer = new AudioBuffer({
      numberOfChannels: 2,
      length: 4800,
      sampleRate: 48000,
    });
    compressed.originalSampleRate = undefined;
    compressed.originalChannels = undefined;
    compressed.originalBitDepth = undefined;
    const state = {
      ...initialState,
      drumSettings: {
        ...initialState.drumSettings,
        presetName: 'Fallback',
        sampleRate: 48000,
        bitDepth: 0,
        channels: 0,
      },
      drumSamples: [compressed, ...initialState.drumSamples.slice(1)],
    };
    const plan = buildDeviceExportPreflight(state, 'drum');
    expect(plan.formatSummary).toBe(
      'WAV · 48 kHz · source depth where known; 16-bit fallback · stereo',
    );
    expect(plan.warnings.join(' ')).toMatch(/bit depth of 1 sound is not known, so 16-bit is used/);
    expect(plan.estimatedBytes).toBe(88 + 4800 * 2 * 2);

    const preserve = buildDeviceExportPreflight(
      { ...state, drumSettings: { ...state.drumSettings, sampleRate: 0 } },
      'drum',
    );
    expect(preserve.formatSummary).toBe(
      'WAV · 48 kHz · source depth where known; 16-bit fallback · stereo',
    );
  });

  it('matches explicit conversion of a legacy mismatch and keep-channel writer semantics', () => {
    const converted = loaded('stereo-source', 48_000, 0);
    converted.audioBuffer = new AudioBuffer({
      numberOfChannels: 2,
      length: 48_000,
      sampleRate: 48_000,
    });
    converted.originalSampleRate = 44_100;
    converted.originalChannels = 2;
    const drumState = {
      ...initialState,
      drumSettings: {
        ...initialState.drumSettings,
        presetName: 'Fallback',
        sampleRate: 44100,
        bitDepth: 16,
        channels: 1,
      },
      drumSamples: [converted, ...initialState.drumSamples.slice(1)],
    };
    const drum = buildDeviceExportPreflight(drumState, 'drum');
    expect(drum.formatSummary).toBe('WAV · 44.1 kHz · 16-bit · mono');
    expect(drum.estimatedBytes).toBe(88 + 44_100 * 2);

    const mono = {
      ...converted,
      audioBuffer: new AudioBuffer({ numberOfChannels: 1, length: 48_000, sampleRate: 48_000 }),
      originalChannels: 1,
    };
    const keep = buildDeviceExportPreflight(
      {
        ...drumState,
        drumSettings: { ...drumState.drumSettings, sampleRate: 48000, channels: 2 },
        drumSamples: [mono, ...initialState.drumSamples.slice(1)],
      },
      'drum',
    );
    expect(keep.formatSummary).toBe('WAV · 48 kHz · 16-bit · mono');
    expect(keep.estimatedBytes).toBe(88 + 48_000 * 2);
  });

  it('matches explicit legacy-mismatch mono export bytes used by preflight', async () => {
    const converted = loaded('stereo-source', 48_000, 0);
    converted.audioBuffer = new AudioBuffer({
      numberOfChannels: 2,
      length: 48_000,
      sampleRate: 48_000,
    });
    converted.originalSampleRate = 44_100;
    converted.originalChannels = 2;
    const state = {
      ...initialState,
      drumSettings: {
        ...initialState.drumSettings,
        presetName: 'Fallback',
        sampleRate: 44100,
        bitDepth: 16,
        channels: 1,
      },
      drumSamples: [converted, ...initialState.drumSamples.slice(1)],
    };
    const plan = buildDeviceExportPreflight(state, 'drum');
    vi.spyOn(audioContextManager, 'createOfflineContext').mockImplementationOnce(
      (channels, length, sampleRate) =>
        ({
          destination: {},
          createBufferSource: () => ({ buffer: null, connect: vi.fn(), start: vi.fn() }),
          createGain: () => ({ gain: { value: 1 }, connect: vi.fn() }),
          createChannelSplitter: () => ({ connect: vi.fn() }),
          createChannelMerger: () => ({ connect: vi.fn() }),
          startRendering: async () =>
            new AudioBuffer({ numberOfChannels: channels, length, sampleRate }),
        }) as unknown as OfflineAudioContext,
    );
    const zip = await JSZip.loadAsync(
      await generateDrumPatch(state, 'Fallback', 44100, 16, 'mono', 'wav'),
    );
    const patch = JSON.parse(await zip.file('patch.json')!.async('string')) as {
      regions: Array<{ sample: string }>;
    };
    const bytes = await zip.file(patch.regions[0].sample)!.async('uint8array'),
      view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    let dataOffset = 12;
    while (String.fromCharCode(...bytes.slice(dataOffset, dataOffset + 4)) !== 'data')
      dataOffset += 8 + view.getUint32(dataOffset + 4, true);
    expect(view.getUint16(22, true)).toBe(1);
    expect(view.getUint32(24, true)).toBe(44_100);
    // 44 bytes of headers, and 44 for the chunk with the root note.
    expect(view.getUint32(dataOffset + 4, true)).toBe(plan.estimatedBytes - 88);
    expect(bytes.byteLength).toBe(plan.estimatedBytes);
  });

  describe.each(['drum', 'multisample'] as const)('the size of a %s export', (instrument) => {
    beforeEach(() => {
      vi.spyOn(audioContextManager, 'createOfflineContext').mockImplementation(
        (channels, length, sampleRate) =>
          ({
            destination: {},
            createBufferSource: () => ({ buffer: null, connect: vi.fn(), start: vi.fn() }),
            createGain: () => ({ gain: { value: 1 }, connect: vi.fn() }),
            startRendering: async () =>
              new AudioBuffer({ numberOfChannels: channels, length, sampleRate }),
          }) as unknown as OfflineAudioContext,
      );
    });
    afterEach(() => vi.restoreAllMocks());
    const project = (audioFormat: 'wav' | 'aiff', bitDepth: number, extra = {}) => {
      const samples = [loaded('odd', 4_411, 0), loaded('even', 1_000, 1)];
      const settings = { presetName: 'Size', audioFormat, bitDepth, ...extra };
      return {
        ...initialState,
        drumSettings: { ...initialState.drumSettings, ...settings },
        multisampleSettings: { ...initialState.multisampleSettings, ...settings },
        drumSamples: samples,
        multisampleFiles: samples.map((sample, index) => ({
          ...sample,
          rootNote: 60 + index,
          loopStart: 100 / 44_100,
          loopEnd: 701 / 44_100,
        })),
      };
    };
    const formats = [
      ...[0, 8, 12, 16, 24].map((depth) => ['wav', depth] as const),
      ...[0, 8, 12, 16, 24, 32].map((depth) => ['aiff', depth] as const),
    ];

    it.each(formats)('is that of the encoded %s files (bit depth %i)', async (format, depth) => {
      for (const loopEnabled of [true, false]) {
        const state = project(format, depth, { loopEnabled });
        expect(buildDeviceExportPreflight(state, instrument).estimatedBytes).toBe(
          await measureExportAudioBytes(state, instrument),
        );
      }
    });

    it('is that of the files that are cut at the loop end', async () => {
      const state = project('wav', 16, { cutAtLoopEnd: true });
      expect(buildDeviceExportPreflight(state, instrument).estimatedBytes).toBe(
        await measureExportAudioBytes(state, instrument),
      );
    });
  });
});
