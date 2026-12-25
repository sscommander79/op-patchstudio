import { Blob as NodeBlob, File as NodeFile } from 'node:buffer';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  appReducer,
  initialState,
  type AppState,
  type DrumSample,
  type MultisampleFile,
} from '../../context/AppContext';
import { createHistory, reduceHistory } from '../../utils/projectHistory';
import {
  finalizeAudioImport,
  prepareAudioImportFiles,
  padMeantByName,
  placeDrumFiles,
  type PreparedAudioImport,
} from '../../utils/audioImport';
import {
  exportProjectArchive,
  importProjectArchive,
  validateProjectArchiveMetadata,
} from '../../utils/projectArchive';
import { createProjectSnapshot } from '../../utils/projectSerialization';

function audio(value = 0.2) {
  const result = new AudioContext().createBuffer(1, 8, 8_000);
  result.getChannelData(0).fill(value);
  return result;
}
function imported(id: string, name: string): PreparedAudioImport['assets'][number] {
  const buffer = audio();
  const file = new File([name], name, { type: 'audio/wav' });
  return {
    id,
    sourceIdentity: `source-${id}`,
    path: name,
    file,
    audioBuffer: buffer,
    metadata: {
      format: 'wav',
      sampleRate: 8_000,
      bitDepth: 16,
      channels: 1,
      duration: buffer.duration,
      audioBuffer: buffer,
      fileSize: file.size,
      midiNote: -1,
      loopStart: 0,
      loopEnd: buffer.duration,
      hasLoopData: false,
      isFloat: false,
    },
  };
}
function occupied(index: number): DrumSample {
  const buffer = audio(0.8),
    file = new File(['old'], 'old.wav');
  return {
    ...initialState.drumSamples[index],
    file,
    audioBuffer: buffer,
    name: file.name,
    isLoaded: true,
    inPoint: 0,
    outPoint: buffer.duration,
    originalBitDepth: 16,
    originalSampleRate: 8_000,
    originalChannels: 1,
    fileSize: file.size,
    duration: buffer.duration,
    isAssigned: true,
    assignedKey: index,
  };
}
function state(patch: Partial<AppState>): AppState {
  return { ...initialState, ...patch };
}
const PositionalAudioBuffer = globalThis.AudioBuffer as unknown as new (
  channels: number,
  length: number,
  sampleRate: number,
) => AudioBuffer;
beforeEach(() => {
  vi.stubGlobal('Blob', NodeBlob);
  vi.stubGlobal('File', NodeFile);
  vi.stubGlobal(
    'AudioBuffer',
    class extends PositionalAudioBuffer {
      constructor(options: AudioBufferOptions) {
        super(options.numberOfChannels ?? 1, options.length, options.sampleRate);
      }
    },
  );
});
afterEach(() => vi.unstubAllGlobals());

describe('reviewed audio import application', () => {
  it('keeps decoded siblings in input order and reports one per-file decode failure', async () => {
    const records = ['a.wav', 'bad.wav', 'c.wav'].map((name, index) => ({
      id: `id-${index}`,
      path: `kit/${name}`,
      file: new File([name], name),
    }));
    const progress: number[] = [];
    const result = await prepareAudioImportFiles(
      records,
      'drum',
      0,
      'C3',
      undefined,
      (value) => progress.push(value.prepared),
      async (file) => {
        if (file.name === 'bad.wav') throw new Error('decoder rejected content');
        const buffer = audio();
        return {
          format: 'wav' as const,
          sampleRate: 8_000,
          bitDepth: 16,
          channels: 1,
          duration: buffer.duration,
          audioBuffer: buffer,
          fileSize: file.size,
          midiNote: -1,
          loopStart: 0,
          loopEnd: buffer.duration,
          hasLoopData: false,
        };
      },
    );
    expect(result.assets.map((asset) => asset.file.name)).toEqual(['a.wav', 'c.wav']);
    expect(result.rejected).toEqual([
      { id: 'id-1', path: 'kit/bad.wav', reason: 'decoder rejected content' },
    ]);
    expect(progress.at(-1)).toBe(2);
  });

  it('allocates durable source identity independently of a resettable intake ordinal', async () => {
    const file = new File(['audio'], 'restored-prefix.wav'),
      record = { id: 'intake-1-file-1', path: file.name, file };
    const decode = async () => {
      const audioBuffer = audio();
      return {
        format: 'wav' as const,
        sampleRate: 8_000,
        sourceSampleRate: 8_000,
        bitDepth: 16,
        channels: 1,
        sourceChannels: 1,
        duration: audioBuffer.duration,
        audioBuffer,
        fileSize: file.size,
        midiNote: -1,
        loopStart: 0,
        loopEnd: audioBuffer.duration,
        hasLoopData: false,
      };
    };
    const first = await prepareAudioImportFiles(
        [record],
        'drum',
        0,
        'C3',
        undefined,
        undefined,
        decode,
      ),
      freshSession = await prepareAudioImportFiles(
        [record],
        'drum',
        0,
        'C3',
        undefined,
        undefined,
        decode,
      );
    expect(first.assets[0].sourceIdentity).not.toBe('source:intake-1-file-1');
    expect(first.assets[0].sourceIdentity).toMatch(/^[0-9a-f-]{36}$/i);
    expect(freshSession.assets[0].sourceIdentity).not.toBe(first.assets[0].sourceIdentity);
  });

  it.each([
    ['Kick.wav', 0],
    ['BD_01.wav', 0],
    ['Kick alt.wav', 1],
    ['snare.wav', 2],
    ['SD.wav', 2],
    ['Snare-Alt.wav', 3],
    ['Rim.wav', 4],
    ['Clap.wav', 5],
    ['hand_clap 03.wav', 5],
    ['Tambourine.wav', 6],
    ['Shaker.wav', 7],
    ['Closed Hat.wav', 8],
    ['hi-hat closed.wav', 8],
    ['closed_hihat.wav', 8],
    ['CHH.wav', 8],
    ['hh ch.wav', 8],
    ['Clave.wav', 9],
    ['Open Hat.wav', 10],
    ['OHH 2.wav', 10],
    ['Cabasa.wav', 11],
    ['Low Tom.wav', 12],
    ['Ride.wav', 13],
    ['Mid Tom.wav', 14],
    ['Crash.wav', 15],
    ['High Tom.wav', 16],
    ['hi tom.wav', 16],
    ['Cowbell.wav', 17],
    ['Triangle.wav', 18],
    ['Low Tom Alt.wav', 19],
    ['Low Conga.wav', 20],
    ['Wood Stick.wav', 21],
    ['High Conga.wav', 22],
    ['Guiro.wav', 23],
    // In doubt: no pad, half a name, or two different pads.
    ['Tom.wav', undefined],
    ['Hat.wav', undefined],
    ['Alt.wav', undefined],
    ['Loop A.wav', undefined],
    ['Kicker.wav', undefined],
    ['snare_clap.wav', undefined],
    ['open_closed_hat.wav', undefined],
    ['Kick alt snare.wav', undefined],
    // The short name stands there as well, beside the long one.
    ['Kick + Kick Alt.wav', undefined],
    ['Low Tom + Low Tom Alt.wav', undefined],
    ['Snare Alt and Snare.wav', undefined],
    ['Kick Kick.wav', 0],
    // The long name twice is no short name.
    ['Kick Alt + Kick Alt.wav', 1],
    ['Low Tom Alt + Low Tom Alt.wav', 19],
    ['Kick Alt + Kick Alt + Kick.wav', undefined],
  ])('the name %s means pad index %s', (name, padIndex) => {
    expect(padMeantByName(name)).toBe(padIndex);
  });

  const names = (...all: string[]) => all.map((name) => ({ id: name, name: `${name}.wav` }));
  const pads = (places: ReturnType<typeof placeDrumFiles>) =>
    places.map(({ padIndex }) => (padIndex === null ? null : padIndex + 1));

  it('gives the pads by name first, and the rest free pads in the order of the files', () => {
    const files = names(
      'Loop A',
      'Kick',
      'Kick 2',
      'Snare',
      'Tom',
      'Rim',
      'Clap',
      'Closed Hat',
      'Open Hat',
      'Low Tom',
      'Crash',
      'Low Tom Alt',
    );
    const places = placeDrumFiles(files, initialState.drumSamples);
    // Kick alt is free, so the first sound without a clear name gets it.
    expect(pads(places)).toEqual([2, 1, 4, 3, 7, 5, 6, 9, 11, 13, 16, 20]);
    expect(places.filter(({ byOrder }) => byOrder).map(({ id }) => id)).toEqual([
      'Loop A',
      'Kick 2',
      'Tom',
    ]);
    expect(places.some(({ question }) => question)).toBe(false);
  });

  it('gives a chosen pad before one that a name means, without a question', () => {
    const places = placeDrumFiles(
      names('Kick', 'Loop'),
      initialState.drumSamples,
      new Map([['Loop', 0]]),
    );
    expect(pads(places)).toEqual([2, 1]);
    expect(places.map(({ byOrder }) => byOrder)).toEqual([true, false]);
    expect(places.some(({ question }) => question)).toBe(false);
  });

  it('asks when the pad that was chosen, or that a name means, had a sound before', () => {
    const drums = initialState.drumSamples.map((sample, index) =>
      index === 0 ? occupied(0) : sample,
    );
    expect(placeDrumFiles(names('Kick', 'Snare'), drums)).toEqual([
      {
        id: 'Kick',
        padIndex: 1,
        byOrder: true,
        question: 'Pad 1, kick, already has the sound “old.wav”.',
      },
      { id: 'Snare', padIndex: 2, byOrder: false },
    ]);
    // What was chosen by hand goes nowhere else by itself.
    expect(placeDrumFiles(names('Loop'), drums, new Map([['Loop', 0]]))).toMatchObject([
      { padIndex: null, question: 'Pad 1, kick, already has the sound “old.wav”.' },
    ]);
  });

  it('never uses a pad that looks free but gets another sound at export, and names that sound', () => {
    const hidden = { ...occupied(0), name: 'hidden.wav', isAssigned: true, assignedKey: 0 },
      drums = [...initialState.drumSamples, hidden],
      question = expect.stringMatching(/^Pad 1, kick, is used by “hidden.wav”/);
    expect(placeDrumFiles(names('Kick', 'Loop'), drums)).toMatchObject([
      { padIndex: 1, question },
      { padIndex: 2, question: undefined },
    ]);
    expect(placeDrumFiles(names('Loop'), drums, new Map([['Loop', 0]]))).toMatchObject([
      { padIndex: null, question },
    ]);
    // The same is asked again when the sounds are added.
    const before = state({ drumSamples: drums });
    const result = appReducer(before, {
      type: 'COMMIT_PREPARED_IMPORTS',
      payload: {
        operationId: 'hidden',
        prepared: {
          instrument: 'drum',
          expectedProjectGeneration: before.projectGeneration ?? 0,
          assets: [imported('new', 'new.wav')],
          selections: [
            { id: 'new', destination: { kind: 'drum-pad', padIndex: 0, decision: 'choose-empty' } },
          ],
        },
      },
    });
    expect(result.importCommitResult).toMatchObject({ status: 'rejected', error: question });
    expect(result.drumSamples).toBe(drums);
  });

  it('asks about files that find no place where they were dropped, and about those beyond 24', () => {
    const files = names(...Array.from({ length: 25 }, (_, index) => `Loop ${index}`)),
      all = placeDrumFiles(files, initialState.drumSamples);
    expect(pads(all).slice(0, 24)).toEqual(Array.from({ length: 24 }, (_, index) => index + 1));
    expect(all[24]).toMatchObject({ padIndex: null, question: expect.stringMatching(/No pad/) });
    expect(
      placeDrumFiles(
        names('Loop', 'Kick'),
        initialState.drumSamples,
        new Map([
          ['Loop', 4],
          ['Kick', null],
        ]),
      ),
    ).toMatchObject([
      { padIndex: 4 },
      { padIndex: null, question: expect.stringMatching(/more files than places/) },
    ]);
  });

  it('says how many sounds are on pads, and names those that only the order gave a pad', () => {
    const add = (
      all: Array<{ name: string; padIndex: number | null; byOrder?: boolean }>,
      before = state({ drumSamples: initialState.drumSamples }),
    ) =>
      appReducer(before, {
        type: 'COMMIT_PREPARED_IMPORTS',
        payload: {
          operationId: 'line',
          prepared: {
            instrument: 'drum',
            expectedProjectGeneration: before.projectGeneration ?? 0,
            assets: all.map(({ name }) => imported(name, `${name}.wav`)),
            selections: all.map(({ name, padIndex, byOrder }) => ({
              id: name,
              byOrder,
              destination:
                padIndex === null
                  ? { kind: 'drum-unassigned' }
                  : { kind: 'drum-pad', padIndex, decision: 'choose-empty' },
            })),
          },
        },
      }).notifications.at(-1);
    expect(
      add([
        { name: 'Kick', padIndex: 0 },
        { name: 'Loop A', padIndex: 1, byOrder: true },
        { name: 'Take 7', padIndex: 2, byOrder: true },
      ]),
    ).toMatchObject({ message: '3 sounds are on pads. 2 by order only: Loop A, Take 7.' });
    expect(add([{ name: 'Kick', padIndex: 0 }])).toMatchObject({ message: '1 sound is on a pad.' });
    expect(
      add([
        { name: 'Kick', padIndex: 0 },
        { name: 'Loop', padIndex: null },
      ]),
    ).toMatchObject({ message: '1 sound is on a pad. 1 sound kept without a pad.' });
  });

  it('stops retaining decoded buffers after the staged project budget is exhausted', async () => {
    const records = ['large-a.wav', 'large-b.wav'].map((name, index) => ({
      id: `large-${index}`,
      path: name,
      file: new File([name], name),
    }));
    const result = await prepareAudioImportFiles(
      records,
      'drum',
      0,
      'C3',
      undefined,
      undefined,
      async (file) => {
        const buffer = new AudioContext().createBuffer(2, 16, 8_000);
        return {
          format: 'wav' as const,
          sampleRate: 8_000,
          bitDepth: 16,
          channels: 2,
          duration: buffer.duration,
          audioBuffer: buffer,
          fileSize: file.size,
          midiNote: -1,
          loopStart: 0,
          loopEnd: buffer.duration,
          hasLoopData: false,
        };
      },
      { maxDecodedBytes: 160 },
    );
    expect(result.assets.map((asset) => asset.id)).toEqual(['large-0']);
    expect(result.excess).toEqual([
      { id: 'large-1', path: 'large-b.wav', reason: '128 MiB decoded-audio project limit reached' },
    ]);
  });

  it('commits accepted assignments and unassigned originals as one undoable action', () => {
    const before = state({
      drumSamples: initialState.drumSamples.map((sample) => ({
        ...sample,
        isLoaded: false,
        file: null,
        audioBuffer: null,
        name: '',
      })),
    });
    const prepared: PreparedAudioImport = {
      instrument: 'drum',
      expectedProjectGeneration: before.projectGeneration ?? 0,
      assets: [imported('kick', 'kick.wav'), imported('mystery', 'mystery.wav')],
      selections: [
        { id: 'kick', destination: { kind: 'drum-pad', padIndex: 0, decision: 'choose-empty' } },
        { id: 'mystery', destination: { kind: 'drum-unassigned' } },
      ],
    };
    let history = createHistory(before);
    history = reduceHistory(
      history,
      { type: 'COMMIT_PREPARED_IMPORTS', payload: { operationId: 'import-1', prepared } },
      appReducer,
    );
    expect(history.present.importCommitResult).toMatchObject({
      status: 'committed',
      appliedIds: ['kick', 'mystery'],
      assignedCount: 1,
      overflowCount: 1,
    });
    expect(history.present.drumSamples[0]).toMatchObject({
      name: 'kick.wav',
      sourceIdentity: 'source-kick',
      isAssigned: true,
    });
    expect(history.present.drumSamples.at(-1)).toMatchObject({
      name: 'mystery.wav',
      sourceIdentity: 'source-mystery',
      isAssigned: false,
    });
    history = reduceHistory(history, { type: 'UNDO' }, appReducer);
    expect(history.present.drumSamples).toEqual(before.drumSamples);
  });

  it('rejects stale or unconsented occupied replacements without changing project audio', () => {
    const old = occupied(2),
      before = state({
        drumSamples: initialState.drumSamples.map((sample, index) => (index === 2 ? old : sample)),
      });
    const asset = imported('new', 'snare.wav');
    const prepared: PreparedAudioImport = {
      instrument: 'drum',
      expectedProjectGeneration: before.projectGeneration ?? 0,
      assets: [asset],
      selections: [
        {
          id: 'new',
          destination: {
            kind: 'drum-pad',
            padIndex: 2,
            decision: 'replace',
            expected: { file: old.file, audioBuffer: old.audioBuffer },
          },
        },
      ],
    };
    const changed = state({
      drumSamples: before.drumSamples.map((sample, index) => (index === 2 ? occupied(2) : sample)),
    });
    const result = appReducer(changed, {
      type: 'COMMIT_PREPARED_IMPORTS',
      payload: { operationId: 'stale', prepared },
    });
    expect(result.importCommitResult).toMatchObject({ status: 'rejected' });
    expect(result.drumSamples).toBe(changed.drumSamples);
    expect(() =>
      finalizeAudioImport(
        {
          ...prepared,
          selections: [
            { id: 'new', destination: { kind: 'drum-pad', padIndex: 2, decision: 'choose-empty' } },
          ],
        },
        before,
      ),
    ).toThrow(/occupied/i);
  });

  it('replaces no sound on a pad that another one is exported to, and names that one', () => {
    // Shown on pad 1 and exported to 2, and the other way round.
    const crossed = [
        { ...occupied(0), name: 'one.wav', assignedKey: 1 },
        { ...occupied(1), name: 'two.wav', assignedKey: 0 },
      ],
      before = state({
        drumSamples: initialState.drumSamples.map((sample, index) => crossed[index] ?? sample),
      }),
      { file, audioBuffer } = crossed[0],
      result = appReducer(before, {
        type: 'COMMIT_PREPARED_IMPORTS',
        payload: {
          operationId: 'crossed',
          prepared: {
            instrument: 'drum',
            expectedProjectGeneration: before.projectGeneration ?? 0,
            assets: [imported('new', 'snare.wav')],
            selections: [
              {
                id: 'new',
                destination: {
                  kind: 'drum-pad',
                  padIndex: 0,
                  decision: 'replace',
                  expected: { file, audioBuffer },
                },
              },
            ],
          },
        },
      });
    expect(result.importCommitResult).toMatchObject({
      status: 'rejected',
      error: expect.stringMatching(/^Pad 1, kick, is used by “two.wav”, which is shown on pad 2/),
    });
    expect(result.drumSamples).toBe(before.drumSamples);
    // The window that is open says it.
    expect(result.notifications).toEqual(before.notifications);
  });

  it('replaces an unassigned sound of an old project that still has the key of a pad', () => {
    const target = { ...occupied(0), isAssigned: true, assignedKey: 5 },
      asset = imported('replacement', 'replacement.wav'),
      before = state({ drumSamples: [...initialState.drumSamples, target] });
    const { drumSamples, importCommitResult } = appReducer(before, {
      type: 'COMMIT_PREPARED_IMPORTS',
      payload: {
        operationId: 'old-tray-replace',
        prepared: {
          instrument: 'drum',
          expectedProjectGeneration: before.projectGeneration ?? 0,
          assets: [asset],
          selections: [
            {
              id: asset.id,
              destination: {
                kind: 'drum-asset',
                decision: 'replace',
                expected: { file: target.file, audioBuffer: target.audioBuffer },
              },
            },
          ],
        },
      },
    });
    expect(importCommitResult).toMatchObject({ status: 'committed' });
    // It goes where it is shown, as a sound of such a project does when it is moved.
    expect(drumSamples[24]).toMatchObject({
      name: 'replacement.wav',
      isAssigned: false,
      assignedKey: undefined,
    });
  });

  it('replaces the identity-bound unassigned asset after tray movement with fresh provenance as one undo', async () => {
    const source = {
      ...occupied(0),
      isAssigned: false,
      assignedKey: undefined,
      sourceIdentity: 'old-source',
    };
    const target = {
      ...occupied(0),
      isAssigned: false,
      assignedKey: undefined,
      sourceIdentity: 'old-source',
      sliceProvenance: {
        sourceIdentity: 'old-source',
        sourceName: 'break.wav',
        startFrame: 2,
        endFrame: 6,
        sourceFrameCount: 8,
        sourceSampleRate: 8_000,
        sourceChannels: 1,
      },
    };
    const inserted = {
      ...occupied(0),
      file: new File(['other'], 'other.wav'),
      isAssigned: false,
      assignedKey: undefined,
    };
    const before = state({ drumSamples: [...initialState.drumSamples, source, target] });
    const moved = state({ drumSamples: [...initialState.drumSamples, source, inserted, target] });
    const asset = imported('replacement', 'replacement.wav');
    const prepared: PreparedAudioImport = {
      instrument: 'drum',
      expectedProjectGeneration: moved.projectGeneration ?? 0,
      assets: [asset],
      selections: [
        {
          id: asset.id,
          destination: {
            kind: 'drum-asset',
            decision: 'replace',
            expected: { file: target.file, audioBuffer: target.audioBuffer },
          },
        },
      ],
    };

    let history = createHistory(moved);
    history = reduceHistory(
      history,
      { type: 'COMMIT_PREPARED_IMPORTS', payload: { operationId: 'tray-replace', prepared } },
      appReducer,
    );

    expect(history.present.importCommitResult).toMatchObject({
      status: 'committed',
      appliedIds: ['replacement'],
    });
    expect(history.present.drumSamples[26]).toMatchObject({
      name: 'replacement.wav',
      sourceIdentity: 'source-replacement',
      isAssigned: false,
    });
    expect(history.present.drumSamples[26].sliceProvenance).toBeUndefined();
    expect(history.present.drumSamples[25].file?.name).toBe('other.wav');
    const reopened = await importProjectArchive(
      await exportProjectArchive(createProjectSnapshot(history.present)),
    );
    expect(reopened.drumSamples.find((sample) => sample.originalIndex === 26)).toMatchObject({
      name: 'replacement.wav',
      sourceIdentity: 'source-replacement',
      sliceProvenance: undefined,
    });
    history = reduceHistory(history, { type: 'UNDO' }, appReducer);
    expect(history.present.drumSamples).toEqual(moved.drumSamples);
    expect(before.drumSamples[25]).toBe(target);
  });

  it('retains multisample capacity excess and refuses occupied notes without explicit identity-bound replace', () => {
    const existing = Array.from({ length: 23 }, (_, rootNote) => {
      const asset = imported('old-' + rootNote, rootNote + '.wav');
      return {
        file: asset.file,
        audioBuffer: asset.audioBuffer,
        name: asset.file.name,
        isLoaded: true,
        rootNote,
        note: String(rootNote),
        inPoint: 0,
        outPoint: asset.audioBuffer.duration,
        loopStart: 0,
        loopEnd: asset.audioBuffer.duration,
        originalBitDepth: 16,
        originalSampleRate: 8_000,
        originalChannels: 1,
        fileSize: asset.file.size,
        duration: asset.audioBuffer.duration,
        isFloat: false,
      } satisfies MultisampleFile;
    });
    const prepared: PreparedAudioImport = {
      instrument: 'multisample',
      expectedProjectGeneration: initialState.projectGeneration ?? 0,
      assets: [imported('a', 'C4.wav'), imported('b', 'D4.wav')],
      selections: [
        {
          id: 'a',
          destination: { kind: 'multisample-root', rootNote: 60, decision: 'choose-free' },
        },
        {
          id: 'b',
          destination: { kind: 'multisample-root', rootNote: 61, decision: 'choose-free' },
        },
      ],
    };
    const result = appReducer(state({ multisampleFiles: existing }), {
      type: 'COMMIT_PREPARED_IMPORTS',
      payload: { operationId: 'multi', prepared },
    });
    expect(result.importCommitResult).toMatchObject({
      status: 'committed',
      appliedIds: ['a'],
      retainedIds: ['b'],
    });
    expect(result.multisampleFiles).toHaveLength(24);
  });

  it('preserves current multisample loop defaults, note labels, and imported crossfade association', () => {
    const asset = imported('loop', 'matched-C4.wav'),
      before = state({
        multisampleSettings: { ...initialState.multisampleSettings, autoZeroCrossing: false },
        importedMultisamplePreset: {
          type: 'multisampler',
          regions: [{ sample: 'matched-C4.wav', framecount: 8, 'loop.crossfade': 2 }],
        },
      });
    const result = appReducer(before, {
      type: 'COMMIT_PREPARED_IMPORTS',
      payload: {
        operationId: 'loop-import',
        prepared: {
          instrument: 'multisample',
          expectedProjectGeneration: before.projectGeneration ?? 0,
          assets: [asset],
          selections: [
            {
              id: 'loop',
              destination: { kind: 'multisample-root', rootNote: 60, decision: 'choose-free' },
            },
          ],
        },
      },
    });
    expect(result.multisampleFiles[0]).toMatchObject({
      rootNote: 60,
      note: 'C3',
      loopStart: asset.audioBuffer.duration * 0.2,
      loopEnd: asset.audioBuffer.duration * 0.8,
      loopCrossfade: {
        fraction: 0.25,
        importedRaw: 2,
        importedFramecount: 8,
        sourceIdentity: 'matched-C4.wav',
      },
    });
  });

  it('rejects a final imported crossfade that becomes invalid only after audio association without changing project, history, or review', () => {
    const asset = imported('fractional', 'match.wav'),
      before = state({
        multisampleSettings: { ...initialState.multisampleSettings, autoZeroCrossing: false },
        importedMultisamplePreset: {
          type: 'multisampler',
          regions: [{ sample: 'match.wav', framecount: 8, 'loop.crossfade': 0.5 }],
        },
      });
    const prepared: PreparedAudioImport = {
      instrument: 'multisample',
      expectedProjectGeneration: before.projectGeneration ?? 0,
      assets: [asset],
      selections: [
        {
          id: 'fractional',
          destination: { kind: 'multisample-root', rootNote: 60, decision: 'choose-free' },
        },
      ],
    };
    const retainedAsset = prepared.assets[0];
    const history = reduceHistory(
      createHistory(before),
      {
        type: 'COMMIT_PREPARED_IMPORTS',
        payload: { operationId: 'fractional-crossfade', prepared },
      },
      appReducer,
    );

    expect(history.present.importCommitResult).toMatchObject({
      operationId: 'fractional-crossfade',
      status: 'rejected',
      error: expect.stringMatching(/imported crossfade value/i),
    });
    expect(history.present.drumSamples).toBe(before.drumSamples);
    expect(history.present.multisampleFiles).toBe(before.multisampleFiles);
    expect(history.past).toHaveLength(0);
    expect(prepared.assets).toEqual([retainedAsset]);
    expect(() =>
      validateProjectArchiveMetadata(createProjectSnapshot(history.present)),
    ).not.toThrow();
  });

  it('rejects a late prepared operation after a whole-project replacement', () => {
    const asset = imported('late', 'late.wav');
    const prepared: PreparedAudioImport = {
      instrument: 'drum',
      expectedProjectGeneration: 3,
      assets: [asset],
      selections: [{ id: 'late', destination: { kind: 'drum-unassigned' } }],
    };
    expect(() => finalizeAudioImport(prepared, state({ projectGeneration: 4 }))).toThrow(
      /project was replaced/i,
    );
  });
});

it('retains original imported audio while applying selected section and valid loops', () => {
  const asset = imported('section', 'sound.wav');
  asset.section = { inPoint: 2 / 8000, outPoint: 6 / 8000 };
  const result = finalizeAudioImport(
    {
      instrument: 'multisample',
      expectedProjectGeneration: 0,
      assets: [asset],
      selections: [
        {
          id: asset.id,
          destination: { kind: 'multisample-root', rootNote: 60, decision: 'choose-free' },
        },
      ],
    },
    state({
      multisampleSettings: { ...initialState.multisampleSettings, autoZeroCrossing: false },
    }),
  );
  expect(result.multisampleFiles[0]).toMatchObject({
    inPoint: 2 / 8000,
    outPoint: 6 / 8000,
    loopStart: 2 / 8000,
    loopEnd: 6 / 8000,
  });
  expect(result.multisampleFiles[0].audioBuffer).toBe(asset.audioBuffer);
});
