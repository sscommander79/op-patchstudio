import { initialState, type AppState, type MultisampleFile } from '../../context/AppContext';
export function duplicateZone(name: string, rootNote = 60): MultisampleFile {
  const audioBuffer = new AudioContext().createBuffer(1, 8, 8000);
  audioBuffer
    .getChannelData(0)
    .fill((1 + ([...name].reduce((sum, char) => sum + char.charCodeAt(0), 0) % 63)) / 128);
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
