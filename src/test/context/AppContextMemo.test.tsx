import { memo } from 'react';
import { act, render } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { AppContextProvider, useAppContext, useProjectHistory } from '../../context/AppContext';
import { duplicateZone } from '../fixtures/n5aLegacyDuplicates';
import { HISTORY_ENTRY_LIMIT } from '../../utils/projectHistory';

const { importPresetFromFile } = vi.hoisted(() => ({ importPresetFromFile: vi.fn() }));
vi.mock('../../utils/presetImport', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../utils/presetImport')>()),
  importPresetFromFile,
}));

function observeContext() {
  let current:
    | (ReturnType<typeof useAppContext> & ReturnType<typeof useProjectHistory>)
    | undefined;
  let renders = 0;
  const Consumer = memo(function Consumer() {
    current = { ...useAppContext(), ...useProjectHistory() };
    renders++;
    return null;
  });
  const tree = () => (
    <AppContextProvider>
      <Consumer />
    </AppContextProvider>
  );
  const view = render(tree());
  return {
    get current() {
      if (!current) throw new Error('Context consumer did not render');
      return current;
    },
    get renders() {
      return renders;
    },
    rerender: () => view.rerender(tree()),
  };
}

describe('AppContext identity and update contract', () => {
  it('memoises a parent rerender with unchanged exposed values', () => {
    const probe = observeContext();
    expect(probe.renders).toBe(1);
    probe.rerender();
    expect(probe.renders).toBe(1);
  });

  it('memoises a no-op state dispatch that still creates a history wrapper', () => {
    const probe = observeContext();
    expect(probe.renders).toBe(1);
    act(() =>
      probe.current.dispatch({
        type: 'UPDATE_MULTISAMPLE_FILE',
        payload: { index: 999, updates: { name: 'no such zone' } },
      }),
    );
    expect(probe.renders).toBe(1);
  });

  it('memoises BEGIN_EDIT with unchanged exposed values', () => {
    const probe = observeContext();
    expect(probe.renders).toBe(1);
    act(() => probe.current.beginEdit('unchanged'));
    expect(probe.renders).toBe(1);
  });

  it('memoises END_EDIT with unchanged exposed values', () => {
    const probe = observeContext();
    expect(probe.renders).toBe(1);
    act(() => probe.current.beginEdit('unchanged'));
    const beforeEnd = probe.renders;
    act(() => probe.current.endEdit('unchanged'));
    expect(probe.renders).toBe(beforeEnd);
  });

  it('does not notify consumers when Undo returns the identical history', () => {
    const probe = observeContext();
    expect(probe.renders).toBe(1);
    act(() => probe.current.dispatch({ type: 'UNDO' }));
    expect(probe.renders).toBe(1);
  });

  it('publishes state and every history flag while keeping all callbacks stable', () => {
    const probe = observeContext();
    const callbacks = () => [
      probe.current.dispatch,
      probe.current.beginEdit,
      probe.current.endEdit,
      probe.current.cancelEdit,
      probe.current.importPresetFile,
    ];
    const original = callbacks();
    act(() => probe.current.dispatch({ type: 'SET_DRUM_PRESET_NAME', payload: 'changed' }));
    expect(probe.current.state.drumSettings.presetName).toBe('changed');
    expect(probe.current.canUndo).toBe(true);
    expect(probe.current.canRedo).toBe(false);
    act(() => probe.current.dispatch({ type: 'UNDO' }));
    expect(probe.current.canUndo).toBe(false);
    expect(probe.current.canRedo).toBe(true);
    act(() => probe.current.dispatch({ type: 'REDO' }));
    expect(probe.current.state.drumSettings.presetName).toBe('changed');
    expect(probe.current.canRedo).toBe(false);
    act(() => probe.current.beginEdit('cancel'));
    act(() => probe.current.dispatch({ type: 'SET_DRUM_PRESET_NAME', payload: 'cancelled' }));
    act(() => probe.current.cancelEdit('cancel'));
    expect(probe.current.state.drumSettings.presetName).toBe('changed');
    expect(probe.current.historyLimited).toBe(false);
    act(() => {
      for (let i = 0; i <= HISTORY_ENTRY_LIMIT; i++)
        probe.current.dispatch({ type: 'SET_DRUM_PRESET_NAME', payload: `edit-${i}` });
    });
    expect(probe.current.historyLimited).toBe(true);
    callbacks().forEach((callback, i) => expect(callback).toBe(original[i]));
  });

  it('publishes N5 zone inclusion, root changes, float and native-rate metadata updates', () => {
    const probe = observeContext();
    const zone = {
      ...duplicateZone('float.wav'),
      included: false,
      isFloat: true,
      originalBitDepth: 32,
      originalSampleRate: 44100,
      decodedSampleRate: 48000,
      resampled: true,
    };
    act(() =>
      probe.current.dispatch({
        type: 'RESTORE_SESSION',
        payload: {
          ...probe.current.state,
          drumSamples: probe.current.state.drumSamples.map((sample, originalIndex) => ({
            ...sample,
            originalIndex,
          })),
          multisampleFiles: [zone],
        },
      }),
    );
    expect(probe.current.state.multisampleFiles[0]).toMatchObject(zone);
    expect(probe.renders).toBe(2);
    act(() =>
      probe.current.dispatch({
        type: 'UPDATE_MULTISAMPLE_FILE',
        payload: {
          index: 0,
          updates: {
            included: true,
            rootNote: 72,
            isFloat: false,
            originalBitDepth: 24,
            originalSampleRate: 48000,
            decodedSampleRate: 48000,
            resampled: false,
          },
        },
      }),
    );
    expect(probe.current.state.multisampleFiles[0]).toMatchObject({
      included: true,
      rootNote: 72,
      isFloat: false,
      originalBitDepth: 24,
      originalSampleRate: 48000,
      decodedSampleRate: 48000,
      resampled: false,
    });
    expect(probe.renders).toBe(3);
    act(() => probe.current.dispatch({ type: 'UNDO' }));
    expect(probe.current.state.multisampleFiles[0]).toMatchObject(zone);
    expect(probe.renders).toBe(4);
  });

  it('publishes N5 async preset-import pending and completion state through the stable callback', async () => {
    let finish: ((result: { success: false; error: string }) => void) | undefined;
    importPresetFromFile.mockReturnValueOnce(
      new Promise((resolve) => {
        finish = resolve;
      }),
    );
    const probe = observeContext();
    const callback = probe.current.importPresetFile;
    if (!callback) throw new Error('Provider must supply importPresetFile');
    let pending: Promise<void> | undefined;
    act(() => {
      pending = callback(new File(['bad'], 'bad.json'), 'multisample');
    });
    expect(probe.current.state.pendingPresetImport).toMatchObject({ expectedProjectGeneration: 0 });
    expect(probe.renders).toBe(2);
    await act(async () => {
      if (!finish || !pending) throw new Error('Preset import did not start');
      finish({ success: false, error: 'invalid preset' });
      await pending;
    });
    expect(probe.current.state.pendingPresetImport).toBeUndefined();
    expect(probe.current.state.notifications.at(-1)?.message).toBe('invalid preset');
    expect(probe.current.importPresetFile).toBe(callback);
    expect(probe.renders).toBe(3);
  });
});
