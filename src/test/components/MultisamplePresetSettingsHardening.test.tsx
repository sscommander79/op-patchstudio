import { StrictMode } from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { AppAction, AppState } from '../../context/AppContext';
import { AppContextProvider, useAppContext, useProjectHistory } from '../../context/AppContext';
import { MultisamplePresetSettings } from '../../components/multisample/MultisamplePresetSettings';

const { actions } = vi.hoisted(() => ({ actions: [] as AppAction[] }));

// Observe dispatches, forwarding every action to the real provider/reducer.
vi.mock('../../context/AppContext', async () => {
  const actual = await vi.importActual<typeof import('../../context/AppContext')>(
    '../../context/AppContext',
  );
  return {
    ...actual,
    useAppContext: () => {
      const context = actual.useAppContext();
      return {
        ...context,
        dispatch: (action: AppAction) => {
          actions.push(action);
          context.dispatch(action);
        },
      };
    },
  };
});

function Harness({ changeContextBeforeEdit = false }: { changeContextBeforeEdit?: boolean }) {
  const { state, dispatch } = useAppContext();
  const { canUndo, canRedo } = useProjectHistory();
  return (
    <>
      <button onClick={() => dispatch({ type: 'UNDO' })}>undo</button>
      <button onClick={() => dispatch({ type: 'REDO' })}>redo</button>
      <output aria-label="settings">{JSON.stringify(state.multisampleSettings)}</output>
      <output aria-label="history">{JSON.stringify({ canUndo, canRedo })}</output>
      <div
        onChangeCapture={(event) => {
          if (changeContextBeforeEdit && (event.target as HTMLElement).id === 'portamento-type') {
            // A real context write queued before the scalar handler, in the same
            // React event batch: the passive mirror sync cannot have run yet.
            dispatch({ type: 'SET_MULTISAMPLE_WIDTH', payload: 37 });
          }
        }}
      >
        <MultisamplePresetSettings />
      </div>
    </>
  );
}

function renderSettings(changeContextBeforeEdit = false) {
  render(
    <StrictMode>
      <AppContextProvider>
        <Harness changeContextBeforeEdit={changeContextBeforeEdit} />
      </AppContextProvider>
    </StrictMode>,
  );
  fireEvent.click(screen.getByRole('button', { name: 'Advanced settings' }));
  actions.length = 0;
}

function settings(): AppState['multisampleSettings'] {
  return JSON.parse(screen.getByLabelText('settings').textContent!);
}

function step(id: string) {
  const slider = document.getElementById(id)!;
  fireEvent.keyDown(slider, { key: 'ArrowRight' });
  fireEvent.keyUp(slider, { key: 'ArrowRight' });
}

describe('multisample settings under StrictMode', () => {
  beforeEach(() => {
    actions.length = 0;
  });

  it.each([
    ['transpose', 'multisample-transpose', 'SET_MULTISAMPLE_TRANSPOSE', 1],
    ['width', 'multisample-width', 'SET_MULTISAMPLE_WIDTH', 1],
    ['highpass', 'multisample-highpass', 'SET_MULTISAMPLE_HIGHPASS', 1],
    [
      'velocitySensitivity',
      'multisample-velocity-sensitivity',
      'SET_MULTISAMPLE_VELOCITY_SENSITIVITY',
      21,
    ],
    ['volume', 'multisample-volume', 'SET_MULTISAMPLE_VOLUME', 70],
    ['portamentoAmount', 'multisample-portamento-amount', 'SET_MULTISAMPLE_PORTAMENTO_AMOUNT', 1],
  ] as const)('one %s keyboard step dispatches only its field once', (key, id, type, value) => {
    renderSettings();
    const before = settings();
    step(id);

    expect(actions).toEqual([{ type, payload: value }]);
    expect(settings()).toEqual({ ...before, [key]: value });
  });

  it('a scalar edit never writes the other twelve preset fields', () => {
    renderSettings();
    step('multisample-volume');
    const writes = actions.flatMap((action) =>
      action.type === 'BATCH_EDIT' ? action.payload : [action],
    );
    expect(writes.map((action) => action.type)).toEqual(['SET_MULTISAMPLE_VOLUME']);
  });

  it('preserves a context change queued before the scalar handler and passive sync', () => {
    renderSettings(true);
    fireEvent.change(document.getElementById('portamento-type')!, {
      target: { value: 'exponential' },
    });

    expect(settings().portamentoType).toBe('exponential');
    expect(settings().width).toBe(37);
    expect(actions).toEqual([
      { type: 'SET_MULTISAMPLE_WIDTH', payload: 37 },
      { type: 'SET_MULTISAMPLE_PORTAMENTO_TYPE', payload: 'exponential' },
    ]);
    fireEvent.click(screen.getByRole('button', { name: 'undo' }));
    expect(settings().portamentoType).toBe('linear');
    expect(settings().width).toBe(37);
  });

  it('keeps one history entry per multi-step keyboard gesture', () => {
    renderSettings();
    const slider = document.getElementById('multisample-transpose')!;
    for (let gesture = 0; gesture < 2; gesture++) {
      fireEvent.keyDown(slider, { key: 'ArrowRight' });
      fireEvent.keyDown(slider, { key: 'ArrowRight' });
      fireEvent.keyUp(slider, { key: 'ArrowRight' });
    }
    expect(settings().transpose).toBe(4);
    fireEvent.click(screen.getByRole('button', { name: 'undo' }));
    expect(settings().transpose).toBe(2);
    fireEvent.click(screen.getByRole('button', { name: 'undo' }));
    expect(settings().transpose).toBe(0);
    expect(screen.getByLabelText('history')).toHaveTextContent('"canUndo":false');
    fireEvent.click(screen.getByRole('button', { name: 'redo' }));
    expect(settings().transpose).toBe(2);
  });

  it('resets explicit defaults as one undoable step', () => {
    renderSettings();
    const defaults = settings();
    step('multisample-transpose');
    step('multisample-volume');
    const edited = settings();
    actions.length = 0;
    fireEvent.click(screen.getByRole('button', { name: 'reset settings' }));

    expect(settings()).toEqual(defaults);
    const resetBatches = actions.filter((action) => action.type === 'BATCH_EDIT');
    expect(resetBatches).toHaveLength(1);
    expect(resetBatches[0].payload).toHaveLength(13);
    fireEvent.click(screen.getByRole('button', { name: 'undo' }));
    expect(settings()).toEqual(edited);
    fireEvent.click(screen.getByRole('button', { name: 'redo' }));
    expect(settings()).toEqual(defaults);
  });
});
