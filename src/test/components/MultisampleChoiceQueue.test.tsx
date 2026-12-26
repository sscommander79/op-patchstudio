import { useMultisampleRootChoice } from '../../components/multisample/useMultisampleRootChoice';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AppContextProvider, useAppContext, type AppAction } from '../../context/AppContext';
import { useFileUpload } from '../../hooks/useFileUpload';
import { readAudioMetadata } from '../../utils/audioFormats';
import * as projectHistory from '../../utils/projectHistory';
import { duplicateZone } from '../fixtures/n5aLegacyDuplicates';
vi.mock('../../utils/audioFormats', async (original) => ({
  ...(await original<typeof import('../../utils/audioFormats')>()),
  readAudioMetadata: vi.fn(),
}));
function metadata() {
  const zone = duplicateZone('source.wav');
  return {
    duration: zone.outPoint,
    midiNote: 60,
    audioBuffer: zone.audioBuffer!,
    hasLoopData: false,
  } as Awaited<ReturnType<typeof readAudioMetadata>>;
}
let live: ReturnType<typeof useAppContext>;
function Harness() {
  live = useAppContext();
  const { state, dispatch } = useAppContext();
  const upload = useFileUpload();
  const choice = useMultisampleRootChoice();
  return (
    <>
      <output aria-label="Upload error">{state.error ?? 'none'}</output>
      <button onClick={() => void choice.requestLoad(Promise.resolve(null as never))}>
        Cancel pending upload
      </button>
      <button
        onClick={() =>
          dispatch({
            type: 'LOAD_MULTISAMPLE_FILE',
            payload: {
              file: new File(['existing'], 'existing.wav'),
              audioBuffer: metadata().audioBuffer,
              metadata: metadata(),
              rootNoteOverride: 60,
            },
          })
        }
      >
        Occupy 60
      </button>
      <button
        onClick={() =>
          dispatch({
            type: 'BATCH_EDIT',
            payload: state.multisampleFiles.map((_, index) => ({
              type: 'CLEAR_MULTISAMPLE_FILE' as const,
              payload: state.multisampleFiles.length - index - 1,
            })),
          })
        }
      >
        Clear zones
      </button>
      <button onClick={() => void upload.handleMultisampleUpload(new File(['a'], 'first.wav'), 60)}>
        First drop
      </button>
      <button
        onClick={() => void upload.handleMultisampleUpload(new File(['b'], 'second.wav'), 60)}
      >
        Second drop
      </button>
      <button
        onClick={() =>
          dispatch({
            type: 'LOAD_MULTISAMPLE_FILE',
            payload: {
              file: new File(['59'], 'other.wav'),
              audioBuffer: metadata().audioBuffer,
              metadata: metadata(),
              rootNoteOverride: 59,
            },
          })
        }
      >
        Occupy 59
      </button>
      <button
        onClick={() =>
          dispatch({
            type: 'BATCH_EDIT',
            payload: Array.from({ length: 24 }, (_, n) => ({
              type: 'LOAD_MULTISAMPLE_FILE' as const,
              payload: {
                file: new File([`${n}`], `${n}.wav`),
                audioBuffer: metadata().audioBuffer,
                metadata: metadata(),
                rootNoteOverride: n + 48,
              },
            })),
          })
        }
      >
        Fill 24 zones
      </button>
      <button
        onClick={() =>
          void upload.handleMultisampleUpload(new File(['invalid'], 'invalid.wav'), 128)
        }
      >
        Invalid drop
      </button>
      <button
        onClick={() => {
          const shared = duplicateZone('shared.wav');
          dispatch({
            type: 'RESTORE_SESSION',
            payload: {
              ...state,
              drumSamples: [],
              multisampleFiles: [
                { ...shared, name: 'first.wav', rootNote: 72 },
                { ...shared, name: 'second.wav', rootNote: 48 },
              ],
            },
          });
        }}
      >
        Seed shared audio
      </button>
      <button onClick={() => choice.request(1, { rootNote: 60 })}>Move second shared zone</button>
      <button onClick={() => choice.request(1, { rootNote: 72 })}>Move second to 72</button>
      <output aria-label="Zone state">
        {JSON.stringify(state.multisampleFiles.map((zone) => [zone.name, zone.rootNote]))}
      </output>
    </>
  );
}
beforeEach(() => vi.mocked(readAudioMetadata).mockReset().mockResolvedValue(metadata()));
function setup() {
  render(
    <AppContextProvider>
      <Harness />
    </AppContextProvider>,
  );
}
it('hosts a dialog for a hook-only consumer and resolves two queued drops in FIFO order', async () => {
  setup();
  fireEvent.click(screen.getByText('Occupy 60'));
  fireEvent.click(screen.getByText('First drop'));
  fireEvent.click(screen.getByText('Second drop'));
  expect(
    await screen.findByRole('dialog', { name: 'Root note already assigned' }),
  ).toHaveTextContent('first.wav');
  fireEvent.click(screen.getByRole('button', { name: 'Nearest free key' }));
  await waitFor(() => expect(screen.getByRole('dialog')).toHaveTextContent('second.wav'));
  fireEvent.click(screen.getByRole('button', { name: 'Nearest free key' }));
  await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  expect(screen.getByLabelText('Zone state')).toHaveTextContent('["first.wav",59]');
  expect(screen.getByLabelText('Zone state')).toHaveTextContent('["second.wav",61]');
});
it('says before a replacement when it is too large for Undo', async () => {
  const fits = vi.spyOn(projectHistory, 'canRetainUndoSnapshot').mockReturnValue(false);
  try {
    setup();
    fireEvent.click(screen.getByText('Occupy 60'));
    fireEvent.click(screen.getByText('First drop'));
    const dialog = await screen.findByRole('dialog', { name: 'Root note already assigned' });
    expect(dialog).toHaveTextContent(
      'Replace removes “existing.wav”. This is too large for Undo, so you cannot take it back.',
    );
    const [before, after] = fits.mock.lastCall!;
    expect(before.multisampleFiles.map(({ name }) => name)).toEqual(['existing.wav']);
    expect(after.multisampleFiles.map(({ name }) => name)).toEqual(['first.wav']);
    fits.mockReturnValue(true);
    fireEvent.click(screen.getByText('Second drop'));
    await waitFor(() => expect(dialog).not.toHaveTextContent('too large for Undo'));
  } finally {
    fits.mockRestore();
  }
});
it.each([true, false])(
  'revalidates latest occupancy after decode (initially occupied: %s)',
  async (initiallyOccupied) => {
    let complete!: (value: ReturnType<typeof metadata>) => void;
    vi.mocked(readAudioMetadata).mockReturnValueOnce(
      new Promise((resolve) => {
        complete = resolve;
      }),
    );
    setup();
    if (initiallyOccupied) fireEvent.click(screen.getByText('Occupy 60'));
    fireEvent.click(screen.getByText('First drop'));
    fireEvent.click(screen.getByText(initiallyOccupied ? 'Clear zones' : 'Occupy 60'));
    await act(async () => complete(metadata()));
    if (initiallyOccupied) {
      await waitFor(() =>
        expect(screen.getByLabelText('Zone state')).toHaveTextContent('["first.wav",60]'),
      );
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    } else {
      expect(
        await screen.findByRole('dialog', { name: 'Root note already assigned' }),
      ).toBeVisible();
      expect(screen.getByLabelText('Zone state')).not.toHaveTextContent('first.wav');
      fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    }
  },
);
it('commits a waiting file if its key becomes free while the dialog is open', async () => {
  setup();
  fireEvent.click(screen.getByText('Occupy 60'));
  fireEvent.click(screen.getByText('First drop'));
  await screen.findByRole('dialog');
  fireEvent.click(screen.getByText('Clear zones'));
  await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  expect(screen.getByLabelText('Zone state')).toHaveTextContent('["first.wav",60]');
});
it('keeps request order when the first decode finishes after the second', async () => {
  let complete!: (value: ReturnType<typeof metadata>) => void;
  vi.mocked(readAudioMetadata).mockReturnValueOnce(
    new Promise((resolve) => {
      complete = resolve;
    }),
  );
  setup();
  fireEvent.click(screen.getByText('Occupy 60'));
  fireEvent.click(screen.getByText('First drop'));
  fireEvent.click(screen.getByText('Second drop'));
  await act(async () => complete(metadata()));
  expect(await screen.findByRole('dialog')).toHaveTextContent('first.wav');
  fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
  await waitFor(() => expect(screen.getByRole('dialog')).toHaveTextContent('second.wav'));
  fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
});

it('rechecks the nearest destination against state changed while the choice is open', async () => {
  setup();
  fireEvent.click(screen.getByText('Occupy 60'));
  fireEvent.click(screen.getByText('First drop'));
  await screen.findByRole('dialog');
  fireEvent.click(screen.getByText('Occupy 59'));
  fireEvent.click(screen.getByRole('button', { name: 'Nearest free key' }));
  await waitFor(() =>
    expect(screen.getByLabelText('Zone state')).toHaveTextContent('["first.wav",61]'),
  );
});
it('disables nearest at capacity while allowing an occupied-root replacement', async () => {
  setup();
  fireEvent.click(screen.getByText('Fill 24 zones'));
  fireEvent.click(screen.getByText('First drop'));
  await screen.findByRole('dialog');
  expect(screen.getByRole('button', { name: 'Nearest free key' })).toBeDisabled();
  expect(screen.getByRole('button', { name: 'Replace' })).toBeEnabled();
  fireEvent.click(screen.getByRole('button', { name: 'Replace' }));
  await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  expect(JSON.parse(screen.getByLabelText('Zone state').textContent!)).toHaveLength(24);
  expect(screen.getByLabelText('Zone state')).toHaveTextContent('["first.wav",60]');
});
it('invalid explicit drops offer edit-root and never Replace', async () => {
  setup();
  fireEvent.click(screen.getByText('Invalid drop'));
  await screen.findByRole('dialog', { name: 'Invalid root note' });
  expect(screen.queryByRole('button', { name: 'Replace' })).not.toBeInTheDocument();
  fireEvent.change(screen.getByRole('combobox', { name: 'Edit the root' }), {
    target: { value: '61' },
  });
  await waitFor(() =>
    expect(screen.getByLabelText('Zone state')).toHaveTextContent('["invalid.wav",61]'),
  );
});

it('assigns the exact requested row when multiple zones reference the same file and buffer', async () => {
  setup();
  fireEvent.click(screen.getByText('Seed shared audio'));
  fireEvent.click(screen.getByText('Move second shared zone'));
  await waitFor(() =>
    expect(screen.getByLabelText('Zone state')).toHaveTextContent('["second.wav",60]'),
  );
  expect(screen.getByLabelText('Zone state')).toHaveTextContent('["first.wav",72]');
});

it('shows the full legacy replacement count and replaces both reviewed occupants', async () => {
  setup();
  fireEvent.click(screen.getByText('Occupy 60'));
  fireEvent.click(screen.getByText('Occupy 60'));
  fireEvent.click(screen.getByText('First drop'));
  expect(await screen.findByRole('dialog')).toHaveTextContent('Replace 2 recordings at this note');
  fireEvent.click(screen.getByRole('button', { name: 'Replace' }));
  await waitFor(() =>
    expect(screen.getByLabelText('Zone state')).toHaveTextContent('[["first.wav",60]]'),
  );
});

it('releases a cancelled decode queue position without importing or reporting an error', async () => {
  setup();
  fireEvent.click(screen.getByText('Cancel pending upload'));
  await act(async () => {});
  expect(screen.getByLabelText('Upload error')).toHaveTextContent('none');
  expect(screen.getByLabelText('Zone state')).toHaveTextContent('[]');
  fireEvent.click(screen.getByText('First drop'));
  await waitFor(() =>
    expect(screen.getByLabelText('Zone state')).toHaveTextContent('["first.wav",60]'),
  );
});

describe('the answer Replace', () => {
  const zones = () => JSON.parse(screen.getByLabelText('Zone state').textContent!);
  /** Nothing is rendered between the two. */
  const replaceAfter = (...changes: AppAction[]) =>
    act(async () => {
      changes.forEach(live.dispatch);
      screen.getByRole('button', { name: 'Replace' }).click();
    });
  const other = (rootNoteOverride: number): AppAction => ({
    type: 'LOAD_MULTISAMPLE_FILE',
    payload: {
      file: new File(['other'], 'other.wav'),
      audioBuffer: metadata().audioBuffer,
      metadata: metadata(),
      rootNoteOverride,
    },
  });
  const askForKey = async () => {
    setup();
    const multisampleFiles = [duplicateZone('first.wav', 72), duplicateZone('second.wav', 48)];
    act(() =>
      live.dispatch({
        type: 'RESTORE_SESSION',
        payload: { ...live.state, drumSamples: [], multisampleFiles },
      }),
    );
    fireEvent.click(screen.getByText('Move second to 72'));
    expect(await screen.findByRole('dialog')).toHaveTextContent('Replace removes “first.wav”.');
  };
  const askForFile = async () => {
    setup();
    fireEvent.click(screen.getByText('Occupy 60'));
    fireEvent.click(screen.getByText('First drop'));
    expect(await screen.findByRole('dialog')).toHaveTextContent('Replace removes “existing.wav”.');
  };

  it('gives the key to the recording it was asked for, wherever that is now', async () => {
    await askForKey();
    await replaceAfter({
      type: 'REORDER_MULTISAMPLE_FILES',
      payload: { fromIndex: 1, toIndex: 0 },
    });
    expect(zones()).toEqual([['second.wav', 72]]);
  });
  it.each([
    ['a new key', askForKey],
    ['a new file', askForFile],
  ])('changes nothing in another project: %s', async (_, ask) => {
    await ask();
    const before = live.state.multisampleFiles;
    await replaceAfter({ type: 'BUMP_PROJECT_GENERATION' });
    expect(live.state.multisampleFiles).toBe(before);
    expect(live.state.notifications.map(({ title }) => title)).toEqual(['window closed']);
    expect(screen.queryByRole('dialog')).toBeNull();
  });
  it.each([
    ['a new key', askForKey, 72],
    ['a new file', askForFile, 60],
  ])('takes no other recording away than the one it named: %s', async (_, ask, key) => {
    await ask();
    const [named] = live.state.multisampleFiles;
    await replaceAfter(
      { type: 'UPDATE_MULTISAMPLE_FILE', payload: { index: 0, updates: { rootNote: 90 } } },
      other(key),
    );
    expect(live.state.multisampleFiles.map(({ name }) => name)).toEqual(
      expect.arrayContaining([named.name, 'other.wav']),
    );
    expect(zones()).toContainEqual(['other.wav', key]);
    expect(live.state.multisampleFiles).toHaveLength(3);
  });
});
