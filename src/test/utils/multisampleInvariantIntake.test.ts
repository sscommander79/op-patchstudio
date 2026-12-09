import { describe, expect, it } from 'vitest';
import { initialState } from '../../context/AppContext';
import { finalizeAudioImport, type PreparedAudioImport } from '../../utils/audioImport';
import {
  prepareRecordingApplication,
  finalizeRecordingApplication,
} from '../../utils/recordingApplication';
import { duplicateZone, legacyDuplicateState } from '../fixtures/n5aLegacyDuplicates';
function asset() {
  const zone = duplicateZone('new.wav');
  return {
    id: 'new',
    sourceIdentity: 'new',
    path: 'new.wav',
    file: zone.file!,
    audioBuffer: zone.audioBuffer!,
    metadata: {
      format: 'wav',
      sampleRate: 8000,
      sourceSampleRate: 8000,
      channels: 1,
      sourceChannels: 1,
      bitDepth: 16,
      duration: zone.outPoint,
      fileSize: 6,
      audioBuffer: zone.audioBuffer!,
      midiNote: 60,
      loopStart: 0,
      loopEnd: zone.outPoint,
      hasLoopData: false,
    },
  } as PreparedAudioImport['assets'][number];
}
describe('reviewed multisample intake uses included-zone policy', () => {
  it('imports on an excluded occupied root without removing the excluded audio', () => {
    const state = legacyDuplicateState();
    state.multisampleFiles = [{ ...state.multisampleFiles[0], included: false }];
    const result = finalizeAudioImport(
      {
        instrument: 'multisample',
        expectedProjectGeneration: 0,
        assets: [asset()],
        selections: [
          {
            id: 'new',
            destination: { kind: 'multisample-root', rootNote: 60, decision: 'choose-free' },
          },
        ],
      },
      state,
    );
    expect(result.appliedIds).toEqual(['new']);
    expect(result.multisampleFiles.map((zone) => zone.name)).toEqual(['legacy-a.wav', 'new.wav']);
  });
  it('explicit reviewed replacement removes all included occupants, preserving excluded zones', () => {
    const state = legacyDuplicateState();
    const expected = state.multisampleFiles[0];
    state.multisampleFiles.push({ ...duplicateZone('excluded.wav'), included: false });
    const result = finalizeAudioImport(
      {
        instrument: 'multisample',
        expectedProjectGeneration: 0,
        assets: [asset()],
        selections: [
          {
            id: 'new',
            destination: {
              kind: 'multisample-root',
              rootNote: 60,
              decision: 'replace',
              expected,
              expectedOccupants: state.multisampleFiles.filter((zone) => zone.included !== false),
            },
          },
        ],
      },
      state,
    );
    expect(result.multisampleFiles.map((zone) => zone.name)).toEqual(['excluded.wav', 'new.wav']);
  });
  it('recording prepare and commit ignore excluded roots without changing them', async () => {
    const state = {
      ...initialState,
      multisampleFiles: [{ ...duplicateZone('excluded.wav'), included: false }],
    };
    const prepared = await prepareRecordingApplication({
      instrument: 'multisample',
      state,
      target: { kind: 'multisample' },
      takes: [{ id: 'new', name: 'new', rootNote: 60, audioBuffer: asset().audioBuffer }],
    });
    const result = finalizeRecordingApplication(prepared, state);
    expect(result.multisampleFiles).toHaveLength(2);
    expect(result.multisampleFiles[0].included).toBe(false);
    expect(result.multisampleFiles[1].rootNote).toBe(60);
  });
});

it('recording invalid root 128 has distinct invalid-root wording', async () => {
  await expect(
    prepareRecordingApplication({
      instrument: 'multisample',
      state: initialState,
      target: { kind: 'multisample' },
      takes: [{ id: 'bad', name: 'Bad', rootNote: 128, audioBuffer: asset().audioBuffer }],
    }),
  ).rejects.toThrow(/invalid root/i);
});
it('reviewed replace checks every legacy occupant identity', () => {
  const state = legacyDuplicateState();
  const original = [...state.multisampleFiles];
  const prepared = {
    instrument: 'multisample',
    expectedProjectGeneration: 0,
    assets: [asset()],
    selections: [
      {
        id: 'new',
        destination: {
          kind: 'multisample-root',
          rootNote: 60,
          decision: 'replace',
          expected: original[0],
          expectedOccupants: original,
        },
      },
    ],
  } as PreparedAudioImport;
  state.multisampleFiles[1] = duplicateZone('changed-second.wav');
  expect(() => finalizeAudioImport(prepared, state)).toThrow(/replacement target.*changed/i);
  expect(state.multisampleFiles.map((zone) => zone.name)).toEqual([
    'legacy-a.wav',
    'changed-second.wav',
  ]);
});

it('recording replacement checks every occupying identity again at commit', async () => {
  const state = legacyDuplicateState();
  const occupants = [...state.multisampleFiles];
  const prepared = await prepareRecordingApplication({
    instrument: 'multisample',
    state,
    target: {
      kind: 'multisample',
      rootNote: 60,
      decision: 'replace',
      expected: occupants[0],
      expectedOccupants: occupants,
    },
    takes: [{ id: 'new', name: 'New', rootNote: 60, audioBuffer: asset().audioBuffer }],
  });
  expect(
    finalizeRecordingApplication(prepared, state).multisampleFiles.map((zone) => zone.name),
  ).toEqual(['New.opfloat']);
  state.multisampleFiles[1] = duplicateZone('changed-second.wav');
  expect(() => finalizeRecordingApplication(prepared, state)).toThrow(
    /replacement target.*changed/i,
  );
});
