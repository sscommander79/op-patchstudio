import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { AppContextProvider, useAppContext, useProjectHistory } from '../../context/AppContext';
import { useProjectEditGesture } from '../../hooks/useProjectEditGesture';

function Fader() {
  const { state, dispatch } = useAppContext(),
    { canUndo } = useProjectHistory(),
    gesture = useProjectEditGesture('fader');
  return (
    <>
      <input
        aria-label="fader"
        type="range"
        value={state.drumSettings.presetSettings.volume}
        onChange={(event) =>
          dispatch({ type: 'SET_DRUM_PRESET_VOLUME', payload: Number(event.target.value) })
        }
        {...gesture.sliderProps}
        onPointerUp={gesture.end}
        onKeyUp={gesture.end}
        onBlur={gesture.end}
      />
      <button onClick={() => dispatch({ type: 'UNDO' })} disabled={!canUndo}>
        undo
      </button>
    </>
  );
}
const open = () => {
  render(
    <AppContextProvider>
      <Fader />
    </AppContextProvider>,
  );
  const fader = screen.getByLabelText<HTMLInputElement>('fader'),
    start = fader.value;
  return { fader, start, move: (value: number) => fireEvent.change(fader, { target: { value } }) };
};
const undo = () => fireEvent.click(screen.getByRole('button', { name: 'undo' }));

describe('a movement of a slider is one step of Undo', () => {
  it('also when a window takes the focus while the pointer holds it', () => {
    const { fader, start, move } = open();
    fireEvent.pointerDown(fader);
    move(20);
    fireEvent.blur(fader);
    move(30);
    move(40);
    fireEvent.pointerUp(fader);
    undo();
    expect(fader.value).toBe(start);
    expect(screen.getByRole('button', { name: 'undo' })).toBeDisabled();
  });

  it('and ends when the pointer is taken away after the focus went', () => {
    const { fader, move } = open();
    fireEvent.pointerDown(fader);
    move(20);
    fireEvent.blur(fader);
    fireEvent.pointerCancel(fader);
    move(30);
    undo();
    expect(fader.value).toBe('20');
  });

  it('also when the browser takes the pointer of a finger that goes on moving', () => {
    const { fader, start, move } = open();
    fireEvent.pointerDown(fader);
    move(20);
    fireEvent.pointerCancel(fader);
    move(30);
    fireEvent.blur(fader);
    undo();
    expect(fader.value).toBe(start);
  });

  it('and ends with the focus when the keyboard moved it', () => {
    const { fader, move } = open();
    fireEvent.keyDown(fader, { key: 'ArrowRight' });
    move(20);
    fireEvent.blur(fader);
    move(30);
    undo();
    expect(fader.value).toBe('20');
  });
});
