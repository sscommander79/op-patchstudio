import { describe, expect, it } from 'vitest';
import JSZip from 'jszip';
import { initialState, type AppState } from '../../context/AppContext';
import { serializeProject, deserializeProject } from '../../utils/projectSerialization';
import { restoreLibrarySamples } from '../../utils/libraryUtils';
import { encodeStoredAudio } from '../../utils/storedAudio';
import { generateDrumPatch, generateMultisamplePatch } from '../../utils/patchGeneration';
import { buildDeviceExportPreflight } from '../../utils/deviceExportPreflight';
import { planAudioConversion } from '../../utils/exportPlanning';

function fixture(float = true): AppState {
  const audio = new AudioBuffer({ numberOfChannels: 1, length: 4, sampleRate: 44100 });
  audio.copyToChannel(Float32Array.from([1, -1, 0.5, -0.5]), 0);
  const bytes = new ArrayBuffer(60);
  const view = new DataView(bytes);
  for (const [offset, id] of [[0, 'RIFF'], [8, 'WAVE'], [12, 'fmt '], [36, 'data']] as const)
    Array.from(id).forEach((c, i) => view.setUint8(offset + i, c.charCodeAt(0)));
  view.setUint32(4, 52, true); view.setUint32(16, 16, true);
  view.setUint16(20, float ? 3 : 1, true); view.setUint16(22, 1, true);
  view.setUint32(24, 44100, true); view.setUint32(28, 176400, true);
  view.setUint16(32, 4, true); view.setUint16(34, 32, true); view.setUint32(40, 16, true);
  for (let i = 0; i < 4; i++) view.setFloat32(44 + i * 4, audio.getChannelData(0)[i], true);
  const sample = { ...initialState.drumSamples[0], name: 'legacy', file: new File([bytes], 'legacy.wav'),
    audioBuffer: audio, isLoaded: true, isAssigned: true, assignedKey: 0, originalBitDepth: 32,
    originalSampleRate: 44100, originalChannels: 1, isFloat: false, rootNote: 60,
    inPoint: 0, outPoint: audio.duration, duration: audio.duration, loopStart: 0, loopEnd: audio.duration };
  return { ...initialState, drumSamples: [sample], multisampleFiles: [sample],
    drumSettings: { ...initialState.drumSettings, presetName: 'Legacy', bitDepth: 0, sampleRate: 0, channels: 0, normalize: false },
    multisampleSettings: { ...initialState.multisampleSettings, presetName: 'Legacy', bitDepth: 0, sampleRate: 0, channels: 0, normalize: false, cutAtLoopEnd: false } } as AppState;
}
function chunk(bytes: ArrayBuffer, wanted: string, little: boolean) {
  const view = new DataView(bytes);
  for (let p = 12; p + 8 <= bytes.byteLength;) {
    const id = String.fromCharCode(...new Uint8Array(bytes, p, 4));
    if (id === wanted) return p + 8;
    const size = view.getUint32(p + 4, little); p += 8 + size + (size & 1);
  }
  throw new Error(`Missing ${wanted}`);
}

describe('reviewed source classification and output planning', () => {
  it.each(['session/archive', 'library'] as const)('repairs legacy float classification in memory on %s restore', async (route) => {
    const state = fixture();
    const { session, samples } = serializeProject(state);
    const original = samples[0].metadata.isFloat;
    const restored = route === 'session/archive'
      ? (await deserializeProject(session, async id => samples.find(s => s.id === id) ?? null)).drumSamples
      : await restoreLibrarySamples([{ ...state.drumSamples[0], originalIndex: 0, audioBlob: encodeStoredAudio(state.drumSamples[0].audioBuffer!) }], 'drum');
    expect(restored[0].isFloat).toBe(true);
    expect(samples[0].metadata.isFloat).toBe(original);
    for (const audioFormat of ['wav', 'aiff'] as const) {
      const exportState = { ...state, drumSamples: restored, drumSettings: { ...state.drumSettings, audioFormat } };
      expect(buildDeviceExportPreflight(exportState, 'drum').warnings.join(' ')).toContain('float audio will be converted to 24-bit PCM');
      const zip = await JSZip.loadAsync(await generateDrumPatch(exportState, 'Legacy', undefined, undefined, undefined, audioFormat));
      const member = Object.values(zip.files).find(f => /\.(wav|aif|aiff)$/.test(f.name))!;
      const bytes = await member.async('arraybuffer'); const view = new DataView(bytes);
      expect(audioFormat === 'wav' ? view.getUint16(34, true) : view.getUint16(chunk(bytes, 'COMM', false) + 6)).toBe(24);
    }
  });
  it('falls back to stored format metadata when original bytes are unavailable', async () => {
    const state = fixture(); const { session, samples } = serializeProject(state);
    const saved = { ...samples[0], sourceFile: undefined, metadata: { ...samples[0].metadata, format: 'IEEE Float' } };
    const restored = await deserializeProject({ ...session, multisampleFiles: [] }, async () => saved);
    expect(restored.drumSamples[0].isFloat).toBe(true);
    expect(saved.metadata.isFloat).toBe(false);
  });
  it.each(['wav', 'aiff'] as const)('plans Original integer32 correctly for %s with a distinct note', async audioFormat => {
    const state = fixture(false); state.drumSettings.audioFormat = audioFormat;
    const preflight = buildDeviceExportPreflight(state, 'drum');
    expect(preflight.warnings.some(w => w.includes('float audio'))).toBe(false);
    expect(preflight.warnings.some(w => w.includes('32-bit integer audio is reduced to 24-bit'))).toBe(audioFormat === 'wav');
    if (audioFormat === 'wav') {
      expect(preflight.formatSummary).toContain('24-bit');
      expect(preflight.estimatedBytes).toBe(44 + 4 * 3);
    }
    const zip = await JSZip.loadAsync(await generateDrumPatch(state, 'Integer', undefined, undefined, undefined, audioFormat));
    const bytes = await Object.values(zip.files).find(f => /\.(wav|aif|aiff)$/.test(f.name))!.async('arraybuffer');
    const view = new DataView(bytes);
    expect(audioFormat === 'wav' ? view.getUint16(34, true) : view.getUint16(chunk(bytes, 'COMM', false) + 6)).toBe(audioFormat === 'wav' ? 24 : 32);
    if (audioFormat === 'aiff') expect(view.getInt32(chunk(bytes, 'SSND', false) + 8)).toBe(2147483647);
  });
  it('clamps explicit WAV32 in the plan instead of inside the encoder', () => {
    expect(planAudioConversion({ sourceBuffer: fixture(false).drumSamples[0].audioBuffer!, originalBitDepth: 32, targetBitDepth: 32, normalize: false }).bitDepth).toBe(24);
  });
  it.each(['drum', 'multisample'] as const)('writes AIFF Original PCM24 and explicit32 fl32 for %s', async instrument => {
    const state = fixture(); state.drumSamples[0].isFloat = true;
    for (const depth of [0, 32]) {
      state.drumSettings.audioFormat = state.multisampleSettings.audioFormat = 'aiff';
      state.drumSettings.bitDepth = state.multisampleSettings.bitDepth = depth;
      expect(buildDeviceExportPreflight(state, instrument).warnings.some(w => w.includes('float audio'))).toBe(depth === 0);
      const blob = instrument === 'drum' ? await generateDrumPatch(state, 'Aiff', undefined, depth || undefined, undefined, 'aiff') : await generateMultisamplePatch(state, 'Aiff', undefined, depth || undefined, undefined, undefined, 'aiff');
      const zip = await JSZip.loadAsync(blob); const bytes = await Object.values(zip.files).find(f => /\.aif/.test(f.name))!.async('arraybuffer');
      const view = new DataView(bytes); const comm = chunk(bytes, 'COMM', false); const data = chunk(bytes, 'SSND', false) + 8;
      expect(view.getUint16(comm + 6)).toBe(depth || 24);
      expect(String.fromCharCode(...new Uint8Array(bytes, 8, 4))).toBe(depth ? 'AIFC' : 'AIFF');
      if (depth) {
        expect(String.fromCharCode(...new Uint8Array(bytes, comm + 18, 4))).toBe('fl32');
        expect(Array.from({length: 4}, (_, i) => view.getFloat32(data + i * 4))).toEqual([1, -1, 0.5, -0.5]);
      } else expect(Array.from({length: 4}, (_, i) => (view.getInt8(data + i * 3) << 16) | (view.getUint8(data + i * 3 + 1) << 8) | view.getUint8(data + i * 3 + 2))).toEqual([8388607, -8388608, 4194304, -4194304]);
    }
  });
});
