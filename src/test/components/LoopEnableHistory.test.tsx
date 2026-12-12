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
vi.mock('../../components/multisample/MultisampleFocusWorkspace', () => ({
  MultisampleFocusWorkspace: ({
    onApplyLoopAndEnableLooping,
  }: {
    onApplyLoopAndEnableLooping: (
      index: number,
      loop: { loopStart: number; loopEnd: number },
    ) => void;
  }) => (
    <button onClick={() => onApplyLoopAndEnableLooping(0, { loopStart: 0.02, loopEnd: 0.08 })}>
      Apply suggested loop test
    </button>
  ),
}));
function Harness() {
  const { state, dispatch } = useAppContext();
  return (
    <>
      <button
        onClick={() => {
          const audioBuffer = new AudioBuffer({
            length: 4800,
            sampleRate: 48000,
            numberOfChannels: 1,
          });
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
                    duration: 0.1,
                    sampleRate: 48000,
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
  const previous = screen.getByLabelText('loop state').textContent;
  fireEvent.click(screen.getByText('Apply suggested loop test'));
  expect(screen.getByLabelText('loop state')).toHaveTextContent(
    '{"enabled":true,"start":0.02,"end":0.08}',
  );
  fireEvent.click(screen.getByText('Undo test'));
  expect(screen.getByLabelText('loop state').textContent).toBe(previous);
});
