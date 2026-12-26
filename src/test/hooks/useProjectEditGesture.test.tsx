import { act, fireEvent, render, screen } from '@testing-library/react';
import { useState } from 'react';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { AppContextProvider, useAppContext, useProjectHistory } from '../../context/AppContext';
import { useProjectEditGesture } from '../../hooks/useProjectEditGesture';

// The test page has no PointerEvent, so the id of a pointer would be lost.
class PointerWithId extends MouseEvent {
  pointerId: number;
  pointerType: string;
  constructor(type: string, { pointerId = 1, pointerType = '', ...init }: PointerEventInit = {}) {
    super(type, init);
    this.pointerId = pointerId;
    this.pointerType = pointerType;
  }
}
beforeAll(() => vi.stubGlobal('PointerEvent', PointerWithId));
afterAll(() => vi.unstubAllGlobals());

function Fader({ there = true }: { there?: boolean }) {
  const { state, dispatch } = useAppContext(),
    { canUndo } = useProjectHistory(),
    gesture = useProjectEditGesture('fader'),
    { volume, width } = state.drumSettings.presetSettings;
  return (
    <>
      {there && (
        <input
          aria-label="fader"
          type="range"
          value={volume}
          onChange={(event) =>
            dispatch({ type: 'SET_DRUM_PRESET_VOLUME', payload: Number(event.target.value) })
          }
          {...gesture.sliderProps}
          onPointerUp={gesture.end}
          onKeyUp={gesture.end}
          onBlur={gesture.end}
        />
      )}
      <output aria-label="volume and width">{`${volume} ${width}`}</output>
      <button onClick={() => dispatch({ type: 'SET_DRUM_PRESET_WIDTH', payload: 70 })}>
        width
      </button>
      <button onClick={() => dispatch({ type: 'UNDO' })} disabled={!canUndo}>
        undo
      </button>
    </>
  );
}
/** The control alone can go away, or everything that belongs to it. */
function Screen() {
  const [shown, setShown] = useState<'all' | 'no control' | 'nothing'>('all');
  return (
    <>
      <button onClick={() => setShown('no control')}>take the control away</button>
      <button onClick={() => setShown('nothing')}>close</button>
      {shown === 'nothing' ? <Undo /> : <Fader there={shown === 'all'} />}
    </>
  );
}
function Undo() {
  const { state, dispatch } = useAppContext(),
    { volume, width } = state.drumSettings.presetSettings;
  return (
    <>
      <output aria-label="volume and width">{`${volume} ${width}`}</output>
      <button onClick={() => dispatch({ type: 'SET_DRUM_PRESET_WIDTH', payload: 70 })}>
        width
      </button>
      <button onClick={() => dispatch({ type: 'UNDO' })}>undo</button>
    </>
  );
}
const open = () => {
  render(
    <AppContextProvider>
      <Screen />
    </AppContextProvider>,
  );
  const fader = screen.getByLabelText<HTMLInputElement>('fader'),
    start = fader.value;
  return { fader, start, move: (value: number) => fireEvent.change(fader, { target: { value } }) };
};
const press = (name: string) => fireEvent.click(screen.getByRole('button', { name }));
const undo = () => press('undo');
/** What the browser still does for the same movement of the hand is done. */
const afterwards = () => act(() => new Promise((resolve) => setTimeout(resolve, 5)));

describe('a movement of a slider is one step of Undo', () => {
  it('also when a window takes the focus while the pointer holds it', async () => {
    const { fader, start, move } = open();
    fireEvent.pointerDown(fader);
    move(20);
    fireEvent.blur(fader);
    move(30);
    move(40);
    fireEvent.pointerUp(fader);
    await afterwards();
    undo();
    expect(fader.value).toBe(start);
    expect(screen.getByRole('button', { name: 'undo' })).toBeDisabled();
  });

  it('and ends when the pointer is taken away after the focus went', async () => {
    const { fader, move } = open();
    fireEvent.pointerDown(fader);
    move(20);
    fireEvent.blur(fader);
    fireEvent.pointerCancel(fader);
    await afterwards();
    move(30);
    undo();
    expect(fader.value).toBe('20');
  });

  it('also when the browser takes the pointer of a finger that goes on moving', async () => {
    const { fader, start, move } = open();
    fireEvent.pointerDown(fader);
    move(20);
    fireEvent.pointerCancel(fader);
    move(30);
    fireEvent.blur(fader);
    await afterwards();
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

  it.each([
    ['it is let go beside the control', () => fireEvent.pointerUp(document.body, { pointerId: 1 })],
    ['it is cancelled', () => fireEvent.pointerCancel(document.body, { pointerId: 1 })],
    ['the window loses the focus of the system', () => fireEvent.blur(window)],
  ])('and ends after the last change of the control when %s', async (_, end) => {
    const { fader, start, move } = open();
    fireEvent.pointerDown(fader, { pointerId: 1 });
    move(20);
    end();
    // The browser tells the control of the same movement a moment later.
    move(30);
    await afterwards();
    move(40);
    undo();
    expect(fader.value).toBe('30');
    undo();
    expect(fader.value).toBe(start);
  });

  it.each(['touchEnd', 'touchCancel'] as const)(
    'and a finger that the browser took goes on moving until it is lifted, whatever another one does (%s)',
    async (lifted) => {
      const { fader, start, move } = open(),
        finger = { identifier: 7, target: fader },
        other = { identifier: 8, target: document.body };
      fireEvent.pointerDown(fader, { pointerId: 5, pointerType: 'touch' });
      fireEvent.touchStart(fader, { changedTouches: [finger], touches: [finger] });
      fireEvent.touchStart(document.body, { changedTouches: [other], touches: [finger, other] });
      move(20);
      fireEvent.pointerCancel(fader, { pointerId: 5, pointerType: 'touch' });
      await afterwards();
      move(25);
      fireEvent.touchEnd(document.body, { changedTouches: [other], touches: [finger] });
      fireEvent.touchStart(document.body, { changedTouches: [other], touches: [finger, other] });
      await afterwards();
      move(30);
      fireEvent[lifted](fader, { changedTouches: [finger], touches: [other] });
      await afterwards();
      move(40);
      undo();
      expect(fader.value).toBe('30');
      undo();
      expect(fader.value).toBe(start);
    },
  );

  it('and a second finger on the slider changes nothing of what the first goes on moving', async () => {
    const { fader, start, move } = open(),
      finger = { identifier: 7, target: fader },
      second = { identifier: 8, target: fader };
    fireEvent.pointerDown(fader, { pointerId: 5, pointerType: 'touch' });
    fireEvent.touchStart(fader, { changedTouches: [finger], touches: [finger] });
    move(20);
    fireEvent.pointerCancel(fader, { pointerId: 5, pointerType: 'touch' });
    await afterwards();
    fireEvent.pointerDown(fader, { pointerId: 6, pointerType: 'touch' });
    fireEvent.touchStart(fader, { changedTouches: [second], touches: [finger, second] });
    move(25);
    fireEvent.pointerUp(fader, { pointerId: 6, pointerType: 'touch' });
    fireEvent.touchEnd(fader, { changedTouches: [second], touches: [finger] });
    await afterwards();
    move(30);
    fireEvent.touchEnd(fader, { changedTouches: [finger], touches: [] });
    // Lifted now, so what follows at once is another step.
    fireEvent.pointerDown(fader, { pointerId: 9, pointerType: 'touch' });
    move(40);
    undo();
    expect(fader.value).toBe('30');
    undo();
    expect(fader.value).toBe(start);
  });

  it.each(['ArrowUp', 'PageUp', 'PageDown', 'Home', 'End'])(
    'and is one while %s is held, whatever other key goes up',
    (key) => {
      const { fader, start, move } = open();
      fireEvent.keyDown(fader, { key: 'Shift' });
      fireEvent.keyDown(fader, { key });
      move(20);
      fireEvent.keyUp(fader, { key: 'Shift' });
      fireEvent.keyDown(fader, { key, repeat: true });
      move(30);
      fireEvent.keyUp(fader, { key });
      move(40);
      undo();
      expect(fader.value).toBe('30');
      undo();
      expect(fader.value).toBe(start);
    },
  );

  it('and ends with Command, since a Mac does not tell that the key held with it went up', () => {
    const { fader, move } = open();
    fireEvent.keyDown(fader, { key: 'Meta' });
    fireEvent.keyDown(fader, { key: 'ArrowRight', metaKey: true });
    move(20);
    fireEvent.keyUp(fader, { key: 'Meta' });
    move(30);
    undo();
    expect(fader.value).toBe('20');
  });

  it('and another pointer changes nothing of it', async () => {
    const { fader, start, move } = open();
    fireEvent.pointerDown(fader, { pointerId: 1 });
    move(20);
    for (const where of [document.body, fader]) {
      fireEvent.pointerDown(where, { pointerId: 2 });
      fireEvent.pointerUp(where, { pointerId: 2 });
      fireEvent.pointerDown(where, { pointerId: 3 });
      fireEvent.pointerCancel(where, { pointerId: 3 });
      await afterwards();
      move(Number(fader.value) + 1);
    }
    fireEvent.pointerUp(document.body, { pointerId: 1 });
    await afterwards();
    undo();
    expect(fader.value).toBe(start);
    expect(screen.getByRole('button', { name: 'undo' })).toBeDisabled();
  });

  it('and a second one that follows at once is another step', () => {
    const { fader, move } = open();
    fireEvent.pointerDown(fader, { pointerId: 1 });
    move(20);
    fireEvent.pointerUp(fader, { pointerId: 1 });
    fireEvent.pointerDown(fader, { pointerId: 1 });
    move(30);
    undo();
    expect(fader.value).toBe('20');
  });

  it('and a key that follows at once is another step', async () => {
    const { fader, start, move } = open();
    fireEvent.pointerDown(fader, { pointerId: 1 });
    move(20);
    fireEvent.pointerUp(fader, { pointerId: 1 });
    fireEvent.keyDown(fader, { key: 'ArrowRight' });
    move(21);
    await afterwards();
    move(22);
    fireEvent.keyUp(fader, { key: 'ArrowRight' });
    undo();
    expect(fader.value).toBe('20');
    undo();
    expect(fader.value).toBe(start);
  });

  it.each(['take the control away', 'close'])(
    'and what was changed stays a step of its own when the control goes away while it is held (%s)',
    (goes) => {
      const { fader, start, move } = open(),
        now = () => screen.getByLabelText('volume and width').textContent!.split(' ');
      const [, width] = now();
      fireEvent.pointerDown(fader, { pointerId: 1 });
      move(20);
      press(goes);
      expect(now()).toEqual(['20', width]);
      press('width');
      expect(now()).toEqual(['20', '70']);
      undo();
      expect(now()).toEqual(['20', width]);
      undo();
      expect(now()).toEqual([start, width]);
    },
  );
});
