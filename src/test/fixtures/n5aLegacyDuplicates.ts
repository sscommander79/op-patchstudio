import { initialState, type AppState, type MultisampleFile } from '../../context/AppContext';
export function duplicateZone(name: string, rootNote = 60): MultisampleFile {
  const audioBuffer = new AudioContext().createBuffer(1, 8, 8000);
  let identity = 2166136261;
  for (const char of name) identity = Math.imul(identity ^ char.charCodeAt(0), 16777619) >>> 0;
  const channel = audioBuffer.getChannelData(0);
  channel.forEach((_, frame) => {
    channel[frame] = ((identity >>> ((frame % 4) * 8)) & 255) / 512;
  });
  return {
    name,
    rootNote,
    file: new File(['legacy'], name, { type: 'audio/wav' }),
    audioBuffer,
    isLoaded: true,
    inPoint: 0,
    outPoint: audioBuffer.duration,
    loopStart: 0,
    loopEnd: audioBuffer.duration,
    originalBitDepth: 16,
    originalSampleRate: 8000,
  };
}
export function legacyDuplicateState(): AppState {
  return {
    ...initialState,
    multisampleSettings: { ...initialState.multisampleSettings, presetName: 'Legacy duplicates' },
    multisampleFiles: [duplicateZone('legacy-a.wav'), duplicateZone('legacy-b.wav')],
  };
}
