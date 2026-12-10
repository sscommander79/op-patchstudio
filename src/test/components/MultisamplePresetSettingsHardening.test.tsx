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

  it.each([
    ['playmode', 'playmode', 'SET_MULTISAMPLE_PLAYMODE', 'mono'],
    ['tuningRoot', 'tuning-root', 'SET_MULTISAMPLE_TUNING_ROOT', 7],
    ['loopEnabled', 'multisample-loop-enabled', 'SET_MULTISAMPLE_LOOP_ENABLED', false],
    ['loopOnRelease', 'multisample-loop-onrelease', 'SET_MULTISAMPLE_LOOP_ON_RELEASE', false],
    ['portamentoType', 'portamento-type', 'SET_MULTISAMPLE_PORTAMENTO_TYPE', 'exponential'],
  ] as const)(
    'one %s select or toggle edit dispatches only its field and supports Undo',
    (key, id, type, value) => {
      renderSettings();
      const before = settings();
      const control = document.getElementById(id)!;
      if (typeof value === 'boolean') {
        fireEvent.click(control);
      } else {
        fireEvent.change(control, { target: { value: String(value) } });
      }

      expect(actions).toEqual([{ type, payload: value }]);
      expect(settings()).toEqual({ ...before, [key]: value });
      fireEvent.click(screen.getByRole('button', { name: 'undo' }));
      expect(settings()).toEqual(before);
    },
  );

  it.each([
    ['playmode', 'playmode'],
    ['tuningRoot', 'tuning-root'],
    ['portamentoType', 'portamento-type'],
  ] as const)('re-selecting the current %s option dispatches nothing', (key, id) => {
    renderSettings();
    const before = settings();
    fireEvent.change(document.getElementById(id)!, { target: { value: String(before[key]) } });

    expect(actions).toEqual([]);
    expect(settings()).toEqual(before);
  });

  it.each([
    ['transpose', 'multisample-transpose', 'SET_MULTISAMPLE_TRANSPOSE'],
    ['width', 'multisample-width', 'SET_MULTISAMPLE_WIDTH'],
    ['highpass', 'multisample-highpass', 'SET_MULTISAMPLE_HIGHPASS'],
    [
      'velocitySensitivity',
      'multisample-velocity-sensitivity',
      'SET_MULTISAMPLE_VELOCITY_SENSITIVITY',
    ],
    ['volume', 'multisample-volume', 'SET_MULTISAMPLE_VOLUME'],
    ['portamentoAmount', 'multisample-portamento-amount', 'SET_MULTISAMPLE_PORTAMENTO_AMOUNT'],
  ] as const)('suppresses the %s controlled-value echo after Undo', (key, id, type) => {
    renderSettings();
    const before = settings();
    step(id);
    expect(settings()[key]).not.toBe(before[key]);
    actions.length = 0;

    fireEvent.click(screen.getByRole('button', { name: 'undo' }));

    expect(settings()).toEqual(before);
    expect(document.getElementById(id)).toHaveAttribute('aria-valuenow', String(before[key]));
    expect(actions.filter((action) => action.type === type)).toEqual([]);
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
    // Reconstruct createTrueDefaultSettings explicitly so the test-only commit
    // also passes before the component refactor, without exporting production helpers.
    const trueDefaults = {
      playmode: 'poly',
      loopEnabled: true,
      loopOnRelease: true,
      transpose: 0,
      velocitySensitivity: 20,
      volume: 69,
      width: 0,
      highpass: 0,
      portamentoType: 'linear',
      portamentoAmount: 0,
      tuningRoot: 0,
      ampEnvelope: { attack: 500, decay: 6000, sustain: 22000, release: 12000 },
      filterEnvelope: { attack: 0, decay: 5000, sustain: 18000, release: 10000 },
    } as const;
    expect(resetBatches[0].payload).toEqual([
      { type: 'SET_MULTISAMPLE_PLAYMODE', payload: trueDefaults.playmode },
      { type: 'SET_MULTISAMPLE_TRANSPOSE', payload: trueDefaults.transpose },
      { type: 'SET_MULTISAMPLE_VELOCITY_SENSITIVITY', payload: trueDefaults.velocitySensitivity },
      { type: 'SET_MULTISAMPLE_VOLUME', payload: trueDefaults.volume },
      { type: 'SET_MULTISAMPLE_WIDTH', payload: trueDefaults.width },
      { type: 'SET_MULTISAMPLE_HIGHPASS', payload: trueDefaults.highpass },
      { type: 'SET_MULTISAMPLE_PORTAMENTO_TYPE', payload: trueDefaults.portamentoType },
      { type: 'SET_MULTISAMPLE_PORTAMENTO_AMOUNT', payload: trueDefaults.portamentoAmount },
      { type: 'SET_MULTISAMPLE_TUNING_ROOT', payload: trueDefaults.tuningRoot },
      { type: 'SET_MULTISAMPLE_AMP_ENVELOPE', payload: trueDefaults.ampEnvelope },
      { type: 'SET_MULTISAMPLE_FILTER_ENVELOPE', payload: trueDefaults.filterEnvelope },
      { type: 'SET_MULTISAMPLE_LOOP_ENABLED', payload: trueDefaults.loopEnabled },
      { type: 'SET_MULTISAMPLE_LOOP_ON_RELEASE', payload: trueDefaults.loopOnRelease },
    ]);
    fireEvent.click(screen.getByRole('button', { name: 'undo' }));
    expect(settings()).toEqual(edited);
    fireEvent.click(screen.getByRole('button', { name: 'redo' }));
    expect(settings()).toEqual(defaults);
  });
});
