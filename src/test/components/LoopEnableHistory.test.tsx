import { fireEvent, render, screen } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { AppContextProvider, useAppContext } from '../../context/AppContext';
import { MultisampleTool } from '../../components/multisample/MultisampleTool';
Object.defineProperty(HTMLElement.prototype, 'scrollTo', { value: vi.fn(), configurable: true });
vi.mock('../../hooks/useAudioPlayer', () => ({
  useAudioPlayer: () => ({
    playWithADSR: vi.fn(),
    releaseNote: vi.fn(),
    stopCurrentPlayback: vi.fn(),
  }),
}));
vi.mock('../../components/common/VirtualMidiKeyboard', () => ({ VirtualMidiKeyboard: () => null }));
function Harness() {
  const { state, dispatch } = useAppContext();
  return (
    <>
      <button
        onClick={() => {
          const audioBuffer = new AudioBuffer({
            length: 8000,
            sampleRate: 8000,
            numberOfChannels: 1,
          });
          // A steady tone, so that a loop is found in it.
          const channel = audioBuffer.getChannelData(0);
          for (let frame = 1000; frame < 7000; frame++)
            channel[frame] = Math.sin((2 * Math.PI * frame) / 40) * 0.5;
          dispatch({
            type: 'BATCH_EDIT',
            payload: [
              { type: 'SET_TAB', payload: 'multisample' },
              {
                type: 'LOAD_MULTISAMPLE_FILE',
                payload: {
                  file: new File(['test'], 'C3.wav'),
                  audioBuffer,
                  rootNoteOverride: 60,
                  metadata: {
                    format: 'wav',
                    duration: 1,
                    sampleRate: 8000,
                    bitDepth: 16,
                    channels: 1,
                    isFloat: false,
                    audioBuffer,
                    fileSize: 4,
                    midiNote: 60,
                    loopStart: 0,
                    loopEnd: 0,
                    hasLoopData: false,
                  },
                },
              },
              { type: 'SET_MULTISAMPLE_LOOP_ENABLED', payload: false },
            ],
          });
        }}
      >
        Seed recording
      </button>
      <button onClick={() => dispatch({ type: 'UNDO' })}>Undo test</button>
      <output aria-label="loop state">
        {JSON.stringify({
          enabled: state.multisampleSettings.loopEnabled,
          start: state.multisampleFiles[0]?.loopStart,
          end: state.multisampleFiles[0]?.loopEnd,
        })}
      </output>
      <MultisampleTool />
    </>
  );
}
it('the real tool applies loop points and instrument looping together, and one undo restores both', () => {
  render(
    <AppContextProvider>
      <Harness />
    </AppContextProvider>,
  );
  fireEvent.click(screen.getByText('Seed recording'));
  const loop = () => JSON.parse(screen.getByLabelText('loop state').textContent!);
  const previous = loop();
  expect(previous.enabled).toBe(false);
  fireEvent.click(screen.getByRole('button', { name: 'Suggest start, end and loop' }));
  fireEvent.click(screen.getByRole('button', { name: 'Apply loop and turn looping on' }));
  expect(loop().enabled).toBe(true);
  expect(loop().start).not.toBe(previous.start);
  expect(loop().end).not.toBe(previous.end);
  fireEvent.click(screen.getByText('Undo test'));
  expect(loop()).toEqual(previous);
});
