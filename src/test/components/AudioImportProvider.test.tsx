import { Blob as NodeBlob, File as NodeFile } from 'node:buffer';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { AppContextProvider, useAppContext, useProjectHistory } from '../../context/AppContext';
import { useAudioImport, type AudioImportIntent } from '../../components/common/AudioImportContext';
import { LookAtFiles } from '../../components/common/LookAtFiles';
import { AudioImportProvider } from '../../components/common/AudioImportProvider';
import { cookieUtils, COOKIE_KEYS } from '../../utils/cookies';
import { drumPadClashes } from '../../utils/drumPlaces';
import { findOpenDialog } from '../fixtures/openDialog';

const mocked = vi.hoisted(() => ({ prepare: vi.fn(), hear: vi.fn() }));
vi.mock('../../utils/noteSuggestion', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../utils/noteSuggestion')>()),
  suggestOriginalNote: mocked.hear,
}));
vi.mock('../../utils/audioImport', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../utils/audioImport')>();
  return { ...actual, prepareAudioImportFiles: mocked.prepare };
});

const ADD = /^Add (\d+ )?sounds?$/;
const look = () => screen.getByRole('checkbox', { name: 'Look at files before they are added' });

function buffer(value = 0.2) {
  const result = new AudioContext().createBuffer(1, 8, 8_000);
  result.getChannelData(0).fill(value);
  return result;
}
function metadata(audioBuffer: AudioBuffer) {
  return {
    format: 'wav' as const,
    sampleRate: 8_000,
    sourceSampleRate: 8_000,
    bitDepth: 16,
    channels: 1,
    sourceChannels: 1,
    duration: audioBuffer.duration,
    audioBuffer,
    fileSize: 1,
    midiNote: -1,
    loopStart: 0,
    loopEnd: audioBuffer.duration,
    hasLoopData: false,
  };
}
function Harness({ occupied = false }: { occupied?: boolean }) {
  const intake = useAudioImport();
  const { state, dispatch } = useAppContext();
  const { canUndo } = useProjectHistory();
  return (
    <>
      <button
        onClick={() =>
          intake?.beginFiles([new File(['new'], 'kick.wav')], { instrument: 'drum', drumPads: [0] })
        }
      >
        Start import
      </button>
      <LookAtFiles />
      <button
        onClick={() =>
          intake?.beginFiles(
            [new File(['texture'], 'texture.wav'), new File(['kick'], 'kick.wav')],
            { instrument: 'drum', drumPads: [0] },
          )
        }
      >
        Start explicit batch
      </button>
      <button
        onClick={() =>
          intake?.beginFiles(
            [
              new File(['texture'], 'texture.wav'),
              new File([], 'empty.wav'),
              new File(['kick'], 'kick.wav'),
            ],
            { instrument: 'drum', drumPads: [0, 1, 2] },
          )
        }
      >
        Start batch with rejection
      </button>
      <button onClick={() => dispatch({ type: 'BUMP_PROJECT_GENERATION' })}>Replace project</button>
      {occupied && (
        <>
          <button
            onClick={() => {
              const audioBuffer = buffer(0.7);
              dispatch({
                type: 'LOAD_DRUM_SAMPLE',
                payload: {
                  index: 0,
                  file: new File(['old'], 'old.wav'),
                  audioBuffer,
                  metadata: metadata(audioBuffer),
                },
              });
            }}
          >
            Load occupied
          </button>
          <button
            onClick={() => {
              const audioBuffer = buffer(0.9);
              dispatch({
                type: 'UPDATE_DRUM_SAMPLE',
                payload: {
                  index: 0,
                  updates: { file: new File(['changed'], 'changed.wav'), audioBuffer },
                },
              });
            }}
          >
            Change target
          </button>
        </>
      )}
      <button onClick={() => dispatch({ type: 'UNDO' })}>Undo</button>
      <output aria-label="drum state">
        {JSON.stringify({
          pad0: state.drumSamples[0]?.file?.name,
          loaded: state.drumSamples
            .filter((sample) => sample?.isLoaded)
            .map((sample) => sample.file?.name),
          unassigned: state.drumSamples
            .slice(24)
            .filter((sample) => sample?.isLoaded && !sample.isAssigned)
            .map((sample) => sample.file?.name),
          canUndo,
        })}
      </output>
    </>
  );
}
function MultiHarness() {
  const intake = useAudioImport();
  const { state, dispatch } = useAppContext();
  const load = (rootNote: number, name: string) => {
    const audioBuffer = buffer(0.4);
    return {
      type: 'LOAD_MULTISAMPLE_FILE' as const,
      payload: {
        file: new File([name], name),
        audioBuffer,
        metadata: { ...metadata(audioBuffer), midiNote: rootNote },
        rootNoteOverride: rootNote,
      },
    };
  };
  return (
    <>
      <button
        onClick={() =>
          dispatch({
            type: 'BATCH_EDIT',
            payload: Array.from({ length: 23 }, (_, note) => load(note, `old-${note}.wav`)),
          })
        }
      >
        Load 23
      </button>
      <button onClick={() => dispatch(load(60, 'old-60.wav'))}>Load root 60</button>
      <button
        onClick={() =>
          intake?.beginFiles([new File(['a'], 'a.wav'), new File(['b'], 'b.wav')], {
            instrument: 'multisample',
          })
        }
      >
        Start multi import
      </button>
      <button onClick={() => dispatch({ type: 'CLEAR_MULTISAMPLE_FILE', payload: 0 })}>
        Clear one
      </button>
      <button
        onClick={() => {
          const audioBuffer = buffer(0.9);
          dispatch({
            type: 'UPDATE_MULTISAMPLE_FILE',
            payload: {
              index: 0,
              updates: { file: new File(['changed'], 'changed.wav'), audioBuffer },
            },
          });
        }}
      >
        Change multi target
      </button>
      <span aria-label="multi count">{state.multisampleFiles.length}</span>
      <span aria-label="multi roots">
        {state.multisampleFiles.map((zone) => zone.rootNote).join(',')}
      </span>
      <span aria-label="multi names">
        {state.multisampleFiles.map((zone) => zone.file?.name).join(',')}
      </span>
    </>
  );
}
function setup(occupied = false) {
  return render(
    <AppContextProvider>
      <AudioImportProvider>
        <Harness occupied={occupied} />
      </AudioImportProvider>
    </AppContextProvider>,
  );
}
function setupMulti() {
  return render(
    <AppContextProvider>
      <AudioImportProvider>
        <MultiHarness />
      </AudioImportProvider>
    </AppContextProvider>,
  );
}

const PositionalAudioBuffer = globalThis.AudioBuffer as unknown as new (
  channels: number,
  length: number,
  sampleRate: number,
) => AudioBuffer;
beforeEach(() => {
  cookieUtils.removeCookie(COOKIE_KEYS.LOOK_AT_FILES);
  mocked.prepare.mockReset();
  // No clear note, unless a test says what is heard.
  mocked.hear.mockReset().mockResolvedValue(null);
  vi.stubGlobal('Blob', NodeBlob);
  vi.stubGlobal('File', NodeFile);
  vi.stubGlobal(
    'AudioBuffer',
    class extends PositionalAudioBuffer {
      constructor(options: AudioBufferOptions) {
        super(options.numberOfChannels ?? 1, options.length, options.sampleRate);
      }
    },
  );
});
afterEach(() => vi.unstubAllGlobals());

describe('AudioImportProvider', () => {
  it.each([true, false])(
    'keeps drum Include %s when choosing Keep without a pad and imports only checked rows',
    async (included) => {
      mocked.prepare.mockImplementation(
        async (records: Array<{ id: string; path: string; file: File }>) => ({
          instrument: 'drum',
          expectedProjectGeneration: 0,
          assets: records.map((record) => {
            const audioBuffer = buffer();
            return {
              ...record,
              sourceIdentity: `source-${record.id}`,
              audioBuffer,
              metadata: metadata(audioBuffer),
            };
          }),
          rejected: [],
          excess: [],
        }),
      );
      const user = userEvent.setup();
      setup();
      await user.click(look());
      await user.click(screen.getByRole('button', { name: 'Start explicit batch' }));
      const destination = await screen.findByRole('combobox', {
        name: 'Destination for texture.wav',
      });
      const include = screen.getByRole('checkbox', { name: 'Include texture.wav' });
      if (!included) await user.click(include);
      await user.selectOptions(destination, 'pad:2');
      expect(include).toHaveProperty('checked', included);
      await user.selectOptions(destination, 'unassigned');
      expect(include).toHaveProperty('checked', included);
      await user.click(screen.getByRole('button', { name: ADD }));
      await waitFor(() =>
        expect(screen.getByLabelText('drum state')).toHaveTextContent(
          included ? '"unassigned":["texture.wav"]' : '"unassigned":[]',
        ),
      );
      expect(screen.getByLabelText('drum state')).toHaveTextContent(
        included ? '"loaded":["kick.wav","texture.wav"]' : '"loaded":["kick.wav"]',
      );
      if (included) {
        await waitFor(() =>
          expect(screen.queryByRole('dialog', { name: 'Import audio' })).not.toBeInTheDocument(),
        );
        await user.click(screen.getByRole('button', { name: 'Undo' }));
        expect(screen.getByLabelText('drum state')).toHaveTextContent('"loaded":[]');
      } else {
        expect(screen.getByRole('dialog', { name: 'Import audio' })).toHaveTextContent(
          '1 added; 1 not added',
        );
        expect(screen.getByLabelText('Include texture.wav')).not.toBeChecked();
      }
    },
  );

  it('retains an included multisample collision pending explicit assignment across partial Apply', async () => {
    mocked.prepare.mockImplementation(
      async (records: Array<{ id: string; path: string; file: File }>) => ({
        instrument: 'multisample',
        expectedProjectGeneration: 0,
        assets: records.map((record, index) => {
          const audioBuffer = buffer();
          return {
            ...record,
            sourceIdentity: `source-${record.id}`,
            audioBuffer,
            metadata: { ...metadata(audioBuffer), midiNote: index === 0 ? 60 : 64 },
          };
        }),
        rejected: [],
        excess: [],
      }),
    );
    const user = userEvent.setup();
    setupMulti();
    await user.click(screen.getByRole('button', { name: 'Load root 60' }));
    await user.click(screen.getByRole('button', { name: 'Start multi import' }));
    const row = (name: string) =>
      screen.getByLabelText(`Include ${name}`).closest('li') as HTMLElement;
    await screen.findByLabelText('Include a.wav');
    await user.click(await within(row('a.wav')).findByRole('button', { name: /Yes, assign/ }));
    // The proposal has gone, so its result is announced.
    expect(within(row('a.wav')).getByText(/^Assigned to/)).toHaveAttribute('role', 'status');
    const assignment = screen.getByRole('combobox', { name: 'Assignment for a.wav' });
    await user.selectOptions(assignment, 'replace');
    expect(screen.getByLabelText('Include a.wav')).toBeChecked();
    await user.selectOptions(assignment, 'unassigned');
    expect(screen.getByLabelText('Include a.wav')).toBeChecked();
    expect(screen.getByRole('button', { name: ADD })).toBeDisabled();
    expect(screen.getByLabelText('multi names')).toHaveTextContent(/^old-60.wav$/);
    await user.click(await within(row('b.wav')).findByRole('button', { name: /Yes, assign/ }));
    await user.click(screen.getByRole('button', { name: ADD }));
    await waitFor(() => expect(screen.queryByLabelText('Include b.wav')).not.toBeInTheDocument());
    expect(screen.getByRole('dialog', { name: 'Import audio' })).toHaveTextContent(
      '1 added; 1 not added',
    );
    expect(screen.getByLabelText('Include a.wav')).toBeChecked();
    expect(screen.getByLabelText('multi roots')).toHaveTextContent(/^64,60$/);
    expect(screen.getByLabelText('multi names')).toHaveTextContent(/^b.wav,old-60.wav$/);
    await user.selectOptions(
      screen.getByRole('combobox', { name: 'Assignment for a.wav' }),
      'nearest',
    );
    await user.click(screen.getByRole('button', { name: ADD }));
    await waitFor(() =>
      expect(screen.queryByRole('dialog', { name: 'Import audio' })).not.toBeInTheDocument(),
    );
    expect(screen.getByLabelText('multi roots')).toHaveTextContent(/^64,60,59$/);
    expect(screen.getByLabelText('multi names')).toHaveTextContent(/^b.wav,old-60.wav,a.wav$/);
  });

  it('adds one file to its selected empty pad without opening destination review', async () => {
    const audioBuffer = buffer();
    mocked.prepare.mockImplementation(
      async (records: Array<{ id: string; path: string; file: File }>) => ({
        instrument: 'drum',
        expectedProjectGeneration: 0,
        assets: [
          {
            ...records[0],
            sourceIdentity: 'source-new',
            audioBuffer,
            metadata: metadata(audioBuffer),
          },
        ],
        rejected: [],
        excess: [],
      }),
    );
    const user = userEvent.setup();
    setup();
    await user.click(screen.getByRole('button', { name: 'Start import' }));
    await waitFor(() =>
      expect(screen.getByLabelText('drum state')).toHaveTextContent('"pad0":"kick.wav"'),
    );
    expect(screen.queryByRole('dialog', { name: 'Import audio' })).not.toBeInTheDocument();
    expect(
      screen.queryByRole('combobox', { name: 'Destination for kick.wav' }),
    ).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Undo' }));
    await waitFor(() =>
      expect(screen.getByLabelText('drum state')).not.toHaveTextContent('"pad0":"kick.wav"'),
    );
  });

  it('aborts and closes a pending preparation when the current project is replaced', async () => {
    let signal: AbortSignal | undefined;
    mocked.prepare.mockImplementation((...args: unknown[]) => {
      signal = args[4] as AbortSignal;
      return new Promise(() => {});
    });
    const user = userEvent.setup();
    setup();
    await user.click(screen.getByRole('button', { name: 'Start import' }));
    await waitFor(() => expect(mocked.prepare).toHaveBeenCalled());
    await user.click(screen.getByRole('button', { name: 'Replace project' }));
    await waitFor(() =>
      expect(screen.queryByRole('dialog', { name: 'Import audio' })).not.toBeInTheDocument(),
    );
    expect(signal?.aborted).toBe(true);
  });

  it.each([false, true])(
    'says once that nothing was added when the project is replaced right before Add (React strict: %s)',
    async (strict) => {
      const project = kit(strict);
      hear({ low: 48 });
      project.add(['low'], { instrument: 'multisample' });
      const add = await screen.findByRole('button', { name: 'Add 1 sound' });
      // Both before the next render.
      act(() => {
        project.now().dispatch({ type: 'BUMP_PROJECT_GENERATION' });
        add.click();
      });
      await waitFor(() => expect(check()).toBeNull());
      expect(project.keys()).toEqual({});
      expect(
        project.state().notifications.filter(({ message }) => /project was replaced/.test(message)),
      ).toHaveLength(1);
    },
  );

  it('releases a pending preparation on unmount', async () => {
    let signal: AbortSignal | undefined;
    mocked.prepare.mockImplementation((...args: unknown[]) => {
      signal = args[4] as AbortSignal;
      return new Promise(() => {});
    });
    const user = userEvent.setup();
    const view = setup();
    await user.click(screen.getByRole('button', { name: 'Start import' }));
    await waitFor(() => expect(mocked.prepare).toHaveBeenCalled());
    view.unmount();
    expect(signal?.aborted).toBe(true);
  });

  it('binds replace consent to the reviewed target identity', async () => {
    const audioBuffer = buffer();
    const file = new File(['new'], 'kick.wav');
    mocked.prepare.mockResolvedValue({
      instrument: 'drum',
      expectedProjectGeneration: 0,
      assets: [
        {
          id: 'new',
          sourceIdentity: 'source-new',
          path: file.name,
          file,
          audioBuffer,
          metadata: metadata(audioBuffer),
        },
      ],
      rejected: [],
      excess: [],
    });
    const user = userEvent.setup();
    setup(true);
    await user.click(screen.getByRole('button', { name: 'Load occupied' }));
    await user.click(screen.getByRole('button', { name: 'Start import' }));
    const destination = await screen.findByRole('combobox', { name: 'Destination for kick.wav' });
    await user.selectOptions(destination, 'replace:0');
    await user.click(screen.getByRole('button', { name: 'Change target' }));
    await user.click(screen.getByRole('button', { name: ADD }));
    expect(await screen.findByRole('alert')).toHaveTextContent(
      /changed while imports were preparing/i,
    );
  });

  it('reserves explicit pad intent before filename suggestions', async () => {
    mocked.prepare.mockImplementation(
      async (records: Array<{ id: string; path: string; file: File }>) => ({
        instrument: 'drum',
        expectedProjectGeneration: 0,
        assets: records.map((record) => {
          const audioBuffer = buffer();
          return {
            ...record,
            sourceIdentity: `source-${record.id}`,
            audioBuffer,
            metadata: metadata(audioBuffer),
          };
        }),
        rejected: [],
        excess: [],
      }),
    );
    const user = userEvent.setup();
    setup();
    await user.click(look());
    await user.click(screen.getByRole('button', { name: 'Start explicit batch' }));
    expect(
      await screen.findByRole('combobox', { name: 'Destination for texture.wav' }),
    ).toHaveValue('pad:0');
    expect(screen.getByRole('combobox', { name: 'Destination for kick.wav' })).toHaveValue('pad:1');
    await user.click(screen.getByRole('button', { name: ADD }));
    await waitFor(() =>
      expect(screen.queryByRole('dialog', { name: 'Import audio' })).not.toBeInTheDocument(),
    );
  });

  it('commits a same-turn double Add only once and ignores Escape until its receipt arrives', async () => {
    mocked.prepare.mockImplementation(
      async (records: Array<{ id: string; path: string; file: File }>) => ({
        instrument: 'drum',
        expectedProjectGeneration: 0,
        assets: records.map((record) => {
          const audioBuffer = buffer();
          return {
            ...record,
            sourceIdentity: `source-${record.id}`,
            audioBuffer,
            metadata: metadata(audioBuffer),
          };
        }),
        rejected: [],
        excess: [],
      }),
    );
    const user = userEvent.setup();
    setup();
    await user.click(look());
    await user.click(screen.getByRole('button', { name: 'Start explicit batch' }));
    const add = await screen.findByRole('button', { name: ADD });
    await findOpenDialog('Import audio');
    act(() => {
      fireEvent.click(add);
      fireEvent.click(add);
      fireEvent.keyDown(document, { key: 'Escape' });
    });
    await waitFor(() =>
      expect(screen.queryByRole('dialog', { name: 'Import audio' })).not.toBeInTheDocument(),
    );
    expect(screen.getByLabelText('drum state')).toHaveTextContent(
      '"loaded":["texture.wav","kick.wav"]',
    );
    await user.click(screen.getByRole('button', { name: 'Undo' }));
    expect(screen.getByLabelText('drum state')).toHaveTextContent('"loaded":[]');
    expect(screen.getByLabelText('drum state')).toHaveTextContent('"canUndo":false');
  });

  it('keeps an occupied explicit pad request unassigned through Apply and Undo', async () => {
    mocked.prepare.mockImplementation(
      async (records: Array<{ id: string; path: string; file: File }>) => {
        const record = records[0],
          audioBuffer = buffer();
        return {
          instrument: 'drum',
          expectedProjectGeneration: 0,
          assets: [
            {
              ...record,
              sourceIdentity: 'source-new',
              audioBuffer,
              metadata: metadata(audioBuffer),
            },
          ],
          rejected: [],
          excess: [],
        };
      },
    );
    const user = userEvent.setup();
    setup(true);
    await user.click(screen.getByRole('button', { name: 'Load occupied' }));
    await user.click(screen.getByRole('button', { name: 'Start import' }));
    expect(await screen.findByRole('combobox', { name: 'Destination for kick.wav' })).toHaveValue(
      'unassigned',
    );
    expect(screen.getByRole('dialog', { name: 'Import audio' })).toHaveTextContent(
      /Pad 1, kick, already has the sound “old.wav”/,
    );
    await user.click(screen.getByRole('button', { name: ADD }));
    await waitFor(() =>
      expect(screen.queryByRole('dialog', { name: 'Import audio' })).not.toBeInTheDocument(),
    );
    expect(screen.getByLabelText('drum state')).toHaveTextContent('"pad0":"old.wav"');
    expect(screen.getByLabelText('drum state')).toHaveTextContent(
      '"loaded":["old.wav","kick.wav"]',
    );
    await user.click(screen.getByRole('button', { name: 'Undo' }));
    await waitFor(() =>
      expect(screen.getByLabelText('drum state')).toHaveTextContent('"loaded":["old.wav"]'),
    );
    expect(screen.getByLabelText('drum state')).toHaveTextContent('"pad0":"old.wav"');
  });

  it('keeps explicit file-to-pad intent aligned across rejected batch entries', async () => {
    mocked.prepare.mockImplementation(
      async (records: Array<{ id: string; path: string; file: File }>) => {
        const assets = records.map((record, index) => {
          const audioBuffer = buffer();
          return {
            ...record,
            sourceIdentity: `source-${index}`,
            audioBuffer,
            metadata: metadata(audioBuffer),
          };
        });
        return {
          instrument: 'drum',
          expectedProjectGeneration: 0,
          assets,
          rejected: [{ path: 'empty.wav', reason: 'file is empty' }],
          excess: [],
        };
      },
    );
    const user = userEvent.setup();
    setup();
    await user.click(screen.getByRole('button', { name: 'Start batch with rejection' }));
    expect(
      await screen.findByRole('combobox', { name: 'Destination for texture.wav' }),
    ).toHaveValue('pad:0');
    expect(screen.getByRole('combobox', { name: 'Destination for kick.wav' })).toHaveValue('pad:2');
    expect(screen.getByRole('dialog', { name: 'Import audio' })).toHaveTextContent(
      /empty\.wav: file is empty/i,
    );
  });

  it('requires an explicit identity-bound multisample replacement decision', async () => {
    const audioBuffer = buffer(),
      file = new File(['new'], 'a.wav');
    mocked.prepare.mockResolvedValue({
      instrument: 'multisample',
      expectedProjectGeneration: 0,
      assets: [
        {
          id: 'new',
          sourceIdentity: 'source-new',
          path: file.name,
          file,
          audioBuffer,
          metadata: { ...metadata(audioBuffer), midiNote: 60 },
        },
      ],
      rejected: [],
      excess: [],
    });
    const user = userEvent.setup();
    setupMulti();
    await user.click(screen.getByRole('button', { name: 'Load root 60' }));
    await user.click(screen.getByRole('button', { name: 'Start multi import' }));
    await user.click(await screen.findByRole('button', { name: /Yes, assign/ }));
    const assignment = await screen.findByRole('combobox', { name: 'Assignment for a.wav' });
    expect(assignment).toHaveValue('unassigned');
    expect(assignment).toBeEnabled();
    expect(screen.getByRole('button', { name: ADD })).toBeDisabled();
    expect(screen.getByLabelText('multi count')).toHaveTextContent('1');
    await user.selectOptions(assignment, 'replace');
    await user.click(screen.getByRole('button', { name: 'Change multi target' }));
    await user.click(screen.getByRole('button', { name: ADD }));
    expect(await screen.findByRole('alert')).toHaveTextContent(
      /changed while imports were preparing/i,
    );
  });

  it('tells a note taken by the project apart from a note taken by another file in the same import', async () => {
    const assets = [
      ['a', 60],
      ['b', 64],
      ['c', 64],
    ].map(([id, midiNote]) => {
      const audioBuffer = buffer(),
        file = new File([String(id)], `${id}.wav`);
      return {
        id: String(id),
        sourceIdentity: `source-${id}`,
        path: file.name,
        file,
        audioBuffer,
        metadata: { ...metadata(audioBuffer), midiNote: Number(midiNote) },
      };
    });
    mocked.prepare.mockResolvedValue({
      instrument: 'multisample',
      expectedProjectGeneration: 0,
      assets,
      rejected: [],
      excess: [],
    });
    const user = userEvent.setup();
    setupMulti();
    await user.click(screen.getByRole('button', { name: 'Load root 60' }));
    await user.click(screen.getByRole('button', { name: 'Start multi import' }));
    await waitFor(() => expect(screen.getAllByLabelText(/^Include /)).toHaveLength(3));
    const row = (name: string) =>
      screen.getByLabelText(`Include ${name}`).closest('li') as HTMLElement;
    for (const name of ['a.wav', 'b.wav', 'c.wav'])
      await user.click(await within(row(name)).findByRole('button', { name: /Yes, assign/ }));
    // Replacement is offered only for an existing project sound.
    expect(row('a.wav')).toHaveTextContent(/already has a sound assigned.*replace it/i);
    expect(
      within(row('a.wav')).getByRole('option', { name: 'Replace recording at this note' }),
    ).toBeInTheDocument();
    // b.wav took note 64 first; c.wav lost it to b.wav, so nothing exists to replace and the copy must not say so.
    expect(row('b.wav')).toHaveTextContent(/Assigned to/);
    expect(screen.getByLabelText('Include b.wav')).toBeChecked();
    expect(row('c.wav')).toHaveTextContent(
      /another file in this import is assigned to this key.*assign a different key/i,
    );
    expect(row('c.wav')).not.toHaveTextContent(/already has a recording|replace/i);
    expect(
      within(row('c.wav')).queryByRole('option', { name: /replace/i }),
    ).not.toBeInTheDocument();
    expect(screen.getByLabelText('Include c.wav')).not.toBeChecked();
    // The stated recovery works: a different note makes the file addable, and both land.
    await user.click(within(row('c.wav')).getByRole('button', { name: 'Change' }));
    await user.selectOptions(screen.getByRole('combobox', { name: 'Assign key for c.wav' }), '65');
    expect(screen.getByLabelText('Include c.wav')).toBeChecked();
    await user.click(screen.getByRole('button', { name: ADD }));
    await waitFor(() => expect(screen.getByLabelText('multi count')).toHaveTextContent('3'));
  });

  it('keeps capacity excess in review and consumes each partial apply receipt once', async () => {
    const assets = ['a', 'b'].map((id, index) => {
      const audioBuffer = buffer(),
        file = new File([id], `${id}.wav`);
      return {
        id,
        sourceIdentity: `source-${id}`,
        path: file.name,
        file,
        audioBuffer,
        metadata: { ...metadata(audioBuffer), midiNote: 100 + index },
      };
    });
    mocked.prepare.mockResolvedValue({
      instrument: 'multisample',
      expectedProjectGeneration: 0,
      assets,
      rejected: [],
      excess: [],
    });
    const user = userEvent.setup();
    setupMulti();
    await user.click(screen.getByRole('button', { name: 'Load 23' }));
    await user.click(screen.getByRole('button', { name: 'Start multi import' }));
    await waitFor(() => expect(screen.getAllByLabelText(/^Include /)).toHaveLength(2));
    for (const button of await screen.findAllByRole('button', { name: /Yes, assign/ }))
      await user.click(button);
    await user.click(screen.getByRole('button', { name: ADD }));
    await waitFor(() => expect(screen.queryByLabelText('Include a.wav')).not.toBeInTheDocument());
    expect(screen.getByLabelText('Include b.wav')).toBeInTheDocument();
    expect(screen.getByLabelText('multi count')).toHaveTextContent('24');
    await user.click(screen.getByRole('button', { name: 'Clear one' }));
    await user.click(screen.getByRole('button', { name: ADD }));
    await waitFor(() =>
      expect(screen.queryByRole('dialog', { name: 'Import audio' })).not.toBeInTheDocument(),
    );
    expect(screen.getByLabelText('multi count')).toHaveTextContent('24');
  });
});

it('requires a fresh note confirmation after selecting part of an import', async () => {
  const audioBuffer = buffer();
  mocked.prepare.mockImplementation(
    async (records: Array<{ id: string; path: string; file: File }>) => ({
      instrument: 'multisample',
      expectedProjectGeneration: 0,
      assets: [
        {
          ...records[0],
          sourceIdentity: 'section',
          audioBuffer,
          metadata: { ...metadata(audioBuffer), midiNote: 60 },
        },
      ],
      rejected: [],
      excess: [],
    }),
  );
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({
    beginPath: vi.fn(),
    clearRect: vi.fn(),
    closePath: vi.fn(),
    fill: vi.fn(),
    fillRect: vi.fn(),
    lineTo: vi.fn(),
    moveTo: vi.fn(),
    setLineDash: vi.fn(),
    stroke: vi.fn(),
  } as unknown as CanvasRenderingContext2D);
  const user = userEvent.setup();
  setupMulti();
  await user.click(screen.getByRole('button', { name: 'Start multi import' }));
  await user.click(await screen.findByRole('button', { name: 'Choose a section of a.wav' }));
  fireEvent.change(screen.getByLabelText('Playback start seconds'), {
    target: { value: String(2 / 8000) },
  });
  fireEvent.change(screen.getByLabelText('Playback end seconds'), {
    target: { value: String(6 / 8000) },
  });
  await user.click(screen.getByRole('button', { name: 'Use this section' }));
  expect(await screen.findByRole('combobox', { name: 'Assign key for a.wav' })).toHaveValue('');
  expect(screen.getByRole('checkbox', { name: 'Include a.wav' })).toBeDisabled();
  await user.selectOptions(screen.getByRole('combobox', { name: 'Assign key for a.wav' }), '60');
  expect(screen.getByRole('checkbox', { name: 'Include a.wav' })).toBeChecked();
});

it.each(['replace', 'nearest', 'cancel'] as const)(
  'N5a explicit import collision offers %s without silent reassignment',
  async (decision) => {
    const audioBuffer = buffer(),
      file = new File(['new'], 'a.wav');
    mocked.prepare.mockResolvedValue({
      instrument: 'multisample',
      expectedProjectGeneration: 0,
      assets: [
        {
          id: 'new',
          sourceIdentity: 'source-new',
          path: file.name,
          file,
          audioBuffer,
          metadata: { ...metadata(audioBuffer), midiNote: 60 },
        },
      ],
      rejected: [],
      excess: [],
    });
    const user = userEvent.setup();
    setupMulti();
    await user.click(screen.getByRole('button', { name: 'Load root 60' }));
    await user.click(screen.getByRole('button', { name: 'Start multi import' }));
    await user.click(await screen.findByRole('button', { name: /Yes, assign/ }));
    const assignment = await screen.findByRole('combobox', { name: 'Assignment for a.wav' });
    expect(
      within(assignment).getByRole('option', { name: 'Nearest free key' }),
    ).toBeInTheDocument();
    if (decision === 'cancel') {
      await user.click(screen.getByRole('button', { name: 'Cancel import' }));
      expect(screen.getByLabelText('multi roots')).toHaveTextContent('60');
      expect(screen.getByLabelText('multi count')).toHaveTextContent('1');
    } else {
      await user.selectOptions(assignment, decision);
      await user.click(screen.getByRole('button', { name: ADD }));
      await waitFor(() =>
        expect(screen.queryByRole('dialog', { name: 'Import audio' })).not.toBeInTheDocument(),
      );
      expect(screen.getByLabelText('multi roots')).toHaveTextContent(
        decision === 'nearest' ? '60,59' : '60',
      );
      expect(screen.getByLabelText('multi count')).toHaveTextContent(
        decision === 'nearest' ? '2' : '1',
      );
    }
  },
);

it.each(['accept', 'cancel', 'escape'] as const)(
  'requires resample consent before a direct-pad %s',
  async (decision) => {
    mocked.prepare.mockImplementation(
      async (
        records: Array<{ id: string; path: string; file: File }>,
        _instrument,
        _generation,
        _mapping,
        _signal,
        _progress,
        _decode,
        options,
      ) => {
        if (!options?.allowResampled)
          return {
            assets: [],
            rejected: [
              {
                id: records[0].id,
                path: records[0].path,
                reason:
                  'Native-rate import at 44100 Hz is unavailable. Choose Import resampled or cancel.',
              },
            ],
            excess: [],
            resampleOffers: records,
          };
        const audioBuffer = new AudioBuffer({
          numberOfChannels: 1,
          length: 48000,
          sampleRate: 48000,
        });
        return {
          assets: records.map((record) => ({
            ...record,
            audioBuffer,
            metadata: {
              ...metadata(audioBuffer),
              sourceSampleRate: 44100,
              decodedSampleRate: 48000,
              resampled: true,
            },
          })),
          rejected: [],
          excess: [],
          resampleOffers: [],
        };
      },
    );
    render(
      <AppContextProvider>
        <AudioImportProvider>
          <Harness />
        </AudioImportProvider>
      </AppContextProvider>,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Start import' }));
    await screen.findByRole('button', { name: 'Import resampled' });
    await findOpenDialog();
    expect(JSON.parse(screen.getByLabelText('drum state').textContent!).loaded).toEqual([]);
    if (decision === 'cancel' || decision === 'escape') {
      if (decision === 'escape') fireEvent.keyDown(document, { key: 'Escape' });
      else fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
      await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
      expect(JSON.parse(screen.getByLabelText('drum state').textContent!).loaded).toEqual([]);
      expect(mocked.prepare).toHaveBeenCalledTimes(1);
    } else {
      fireEvent.click(screen.getByRole('button', { name: 'Import resampled' }));
      await screen.findByText(/Resampled import: original 44100 Hz; decoded 48000 Hz/);
      expect(JSON.parse(screen.getByLabelText('drum state').textContent!).loaded).toEqual([]);
      fireEvent.click(screen.getByRole('button', { name: ADD }));
      await waitFor(() =>
        expect(JSON.parse(screen.getByLabelText('drum state').textContent!).loaded).toEqual([
          'kick.wav',
        ]),
      );
    }
  },
);

/** Every file is prepared, except those whose names say otherwise. */
function prepareByName() {
  mocked.prepare.mockImplementation(
    async (
      records: Array<{ id: string; path: string; file: File }>,
      instrument,
      _generation,
      _mapping,
      _signal,
      _progress,
      _decode,
      options,
    ) => {
      const left = (word: string) => records.filter(({ path }) => path.includes(word)),
        offers = options?.allowResampled ? [] : left('other rate');
      return {
        instrument,
        expectedProjectGeneration: 0,
        assets: records
          .filter((record) => !offers.includes(record) && !record.path.includes('damaged'))
          .map((record) => {
            const audioBuffer = buffer();
            return {
              ...record,
              sourceIdentity: `source-${record.id}`,
              audioBuffer,
              metadata: metadata(audioBuffer),
            };
          }),
        rejected: [
          ...left('damaged').map(({ id, path }) => ({ id, path, reason: 'cannot be read' })),
          ...offers.map(({ id, path }) => ({ id, path, reason: 'needs another rate' })),
        ],
        excess: [],
        resampleOffers: offers,
      };
    },
  );
}
type Kit = ReturnType<typeof useAppContext>;
/** A project, and a way to add files to it without a screen of its own. */
function kit(reactStrictMode = false) {
  prepareByName();
  let context!: Kit, intake!: ReturnType<typeof useAudioImport>;
  function Probe() {
    context = useAppContext();
    intake = useAudioImport();
    return (
      <>
        <h1 tabIndex={-1} data-editor-heading>
          Kit
        </h1>
        <LookAtFiles />
      </>
    );
  }
  render(
    <AppContextProvider>
      <AudioImportProvider>
        <Probe />
      </AudioImportProvider>
    </AppContextProvider>,
    { reactStrictMode },
  );
  return {
    add: (names: string[], intent: Partial<AudioImportIntent> = {}) =>
      act(() =>
        intake!.beginFiles(
          names.map((name) => new File([name], `${name}.wav`)),
          { instrument: 'drum', ...intent },
        ),
      ),
    loadZone: (rootNote: number, name: string) =>
      act(() => {
        const audioBuffer = buffer(0.7);
        context.dispatch({
          type: 'LOAD_MULTISAMPLE_FILE',
          payload: {
            file: new File(['old'], `${name}.wav`),
            audioBuffer,
            metadata: { ...metadata(audioBuffer), midiNote: rootNote },
            rootNoteOverride: rootNote,
          },
        });
      }),
    /** The recordings of the instrument, by their key. */
    keys: () =>
      Object.fromEntries(
        context.state.multisampleFiles.map((zone) => [
          zone.rootNote,
          zone.name.replace('.wav', ''),
        ]),
      ),
    load: (index: number, name: string) =>
      act(() => {
        const audioBuffer = buffer(0.7);
        context.dispatch({
          type: 'LOAD_DRUM_SAMPLE',
          payload: {
            index,
            file: new File(['old'], `${name}.wav`),
            audioBuffer,
            metadata: metadata(audioBuffer),
          },
        });
      }),
    dispatch: (action: Parameters<Kit['dispatch']>[0]) => act(() => context.dispatch(action)),
    /** The sounds on pads, by the number of the pad. */
    pads: () =>
      Object.fromEntries(
        context.state.drumSamples
          .slice(0, 24)
          .flatMap((sample, index) =>
            sample.isLoaded ? [[index + 1, sample.name.replace('.wav', '')]] : [],
          ),
      ),
    line: () => context.state.notifications.at(-1)?.message,
    state: () => context.state,
    now: () => context,
  };
}
const check = () => screen.queryByRole('dialog', { name: 'Import audio' });
const place = (name: string) =>
  screen.getByRole('combobox', { name: `Destination for ${name}.wav` }) as HTMLSelectElement;
/** What is heard in each file, by its name. A promise can be answered later. */
function hear(notes: Record<string, number | null | Promise<{ midiNote: number } | null>>) {
  const names = new Map<AudioBuffer, string>();
  mocked.prepare.mockImplementation(
    async (records: Array<{ id: string; path: string; file: File }>, instrument) => ({
      instrument,
      expectedProjectGeneration: 0,
      assets: records.map((record) => {
        const audioBuffer = buffer();
        names.set(audioBuffer, record.path.replace('.wav', ''));
        return {
          ...record,
          sourceIdentity: `source-${record.id}`,
          audioBuffer,
          metadata: metadata(audioBuffer),
        };
      }),
      rejected: [],
      excess: [],
    }),
  );
  mocked.hear.mockImplementation(async (audioBuffer: AudioBuffer) => {
    // A section is a recording of its own, so nobody has given it a name.
    const note = notes[names.get(audioBuffer) ?? 'section'];
    return typeof note === 'number' ? { midiNote: note, cents: 0 } : note;
  });
}
const LOWER = [0, 2, 4, 6, 7, 9, 11, 12, 14, 16, 18, 19, 21, 23];

describe('files for a kit', () => {
  it('goes to the pads at once when nothing is in doubt, as one change', async () => {
    const project = kit();
    project.add(['Kick', 'Loop A', 'Kick 2', 'Snare', 'Tom', 'Kick alt', 'Low Tom Alt']);
    await waitFor(() => expect(Object.keys(project.pads())).toHaveLength(7));
    expect(project.pads()).toEqual({
      1: 'Kick',
      2: 'Kick alt',
      3: 'Snare',
      4: 'Loop A',
      5: 'Kick 2',
      6: 'Tom',
      20: 'Low Tom Alt',
    });
    expect(project.line()).toBe('7 sounds are on pads. 3 by order only: Loop A, Kick 2, Tom.');
    await waitFor(() => expect(check()).toBeNull());
    project.dispatch({ type: 'UNDO' });
    expect(project.pads()).toEqual({});
  });

  it('never shows the list of files while it adds them without a question', async () => {
    const project = kit(),
      seen: boolean[] = [],
      watch = new MutationObserver(() =>
        seen.push(Boolean(screen.queryByRole('combobox', { name: /^Destination/ }))),
      );
    watch.observe(document.body, { childList: true, subtree: true });
    project.add(['Kick', 'Snare']);
    await waitFor(() => expect(Object.keys(project.pads())).toHaveLength(2));
    await waitFor(() => expect(check()).toBeNull());
    watch.disconnect();
    expect(seen.length).toBeGreaterThan(0);
    expect(seen).not.toContain(true);
  });

  it('asks about a change of rate, and that file keeps its turn', async () => {
    const project = kit();
    project.add(['Loop A', 'Loop B other rate', 'Loop C']);
    fireEvent.click(await screen.findByRole('button', { name: 'Import resampled' }));
    expect(await screen.findByLabelText('Include Loop A.wav')).toBeChecked();
    expect(['Loop A', 'Loop B other rate', 'Loop C'].map((name) => place(name).value)).toEqual([
      'pad:0',
      'pad:1',
      'pad:2',
    ]);
    expect(project.pads()).toEqual({});
    fireEvent.click(screen.getByRole('button', { name: 'Add 3 sounds' }));
    await waitFor(() =>
      expect(project.pads()).toEqual({ 1: 'Loop A', 2: 'Loop B other rate', 3: 'Loop C' }),
    );
    expect(project.line()).toMatch(/3 by order only: Loop A, Loop B other rate, Loop C/);
  });

  it('opens the check for a damaged file, and says which it is', async () => {
    const project = kit();
    project.add(['Kick', 'damaged', 'Snare']);
    expect(await screen.findByText('damaged.wav: cannot be read')).toBeVisible();
    expect(place('Snare')).toHaveValue('pad:2');
    expect(project.pads()).toEqual({});
  });

  it.each([
    ['that a name means', {}, 'pad:1'],
    ['that was chosen', { drumPads: [0] }, 'unassigned'],
  ])('opens the check when the pad %s had a sound before', async (_, intent, proposed) => {
    const project = kit();
    project.load(0, 'old');
    project.add(['Kick'], intent);
    expect(
      await screen.findByText('Pad 1, kick, already has the sound “old.wav”.'),
    ).toBeInTheDocument();
    expect(place('Kick')).toHaveValue(proposed);
    // Only the choice of the person replaces it, and the old sound is kept.
    fireEvent.change(place('Kick'), { target: { value: 'replace:0' } });
    fireEvent.click(screen.getByRole('button', { name: 'Add 1 sound' }));
    await waitFor(() => expect(project.pads()).toEqual({ 1: 'Kick' }));
    expect(project.state().drumSamples[24]).toMatchObject({ name: 'old.wav', isAssigned: false });
  });

  it('opens the check for every replacement, also of a sound without a pad', async () => {
    const project = kit();
    project.load(0, 'old');
    const { file, audioBuffer } = project.state().drumSamples[0];
    project.add(['Snare'], {
      drumPadReplacement: { padIndex: 0, expected: { file, audioBuffer } },
    });
    expect(await screen.findByText('This replaces the sound on pad 1, kick.')).toBeInTheDocument();
    expect(place('Snare')).toHaveValue('replace:0');
    fireEvent.click(screen.getByRole('button', { name: 'Cancel import' }));
    project.add(['Snare'], { drumReplacement: { file, audioBuffer } });
    expect(
      await screen.findByText('This replaces the sound without a pad that you chose.'),
    ).toBeInTheDocument();
    expect(project.pads()).toEqual({ 1: 'old' });
  });

  it('opens the check when a pad looks free but another sound is exported to it', async () => {
    const project = kit();
    project.load(4, 'hidden');
    project.dispatch({
      type: 'UPDATE_DRUM_SAMPLE',
      payload: { index: 4, updates: { assignedKey: 0 } },
    });
    project.add(['Kick', 'Loop']);
    const reason = await screen.findByText(/^Pad 1, kick, is used by “hidden.wav”/);
    expect(place('Kick')).toHaveValue('pad:1');
    expect(place('Loop')).toHaveValue('pad:2');
    // It cannot be chosen either, and the text says why.
    fireEvent.change(place('Loop'), { target: { value: 'pad:0' } });
    expect(place('Loop')).toHaveValue('pad:2');
    expect(screen.getAllByText(reason.textContent!)).toHaveLength(2);
  });

  it('refuses by name to replace a sound on a pad that another one is exported to', async () => {
    const project = kit();
    // Shown on pad 1 and exported to 2, and the other way round.
    for (const [index, name, assignedKey] of [
      [0, 'one', 1],
      [1, 'two', 0],
    ] as const) {
      project.load(index, name);
      project.dispatch({
        type: 'UPDATE_DRUM_SAMPLE',
        payload: { index, updates: { assignedKey } },
      });
    }
    const { file, audioBuffer } = project.state().drumSamples[0],
      why = /^Pad 1, kick, is used by “two.wav”, which is shown on pad 2, kick alt\./;
    project.add(['Snare'], {
      drumPadReplacement: { padIndex: 0, expected: { file, audioBuffer } },
    });
    expect(await screen.findByText(why)).toBeInTheDocument();
    expect(place('Snare')).toHaveValue('unassigned');
    fireEvent.change(place('Snare'), { target: { value: 'pad:2' } });
    expect(screen.queryByText(why)).toBeNull();
    fireEvent.change(place('Snare'), { target: { value: 'replace:0' } });
    expect(screen.getByText(why)).toBeInTheDocument();
    expect(place('Snare')).toHaveValue('pad:2');
    fireEvent.click(screen.getByRole('button', { name: 'Add 1 sound' }));
    await waitFor(() => expect(project.pads()).toEqual({ 1: 'one', 2: 'two', 3: 'Snare' }));
    expect(drumPadClashes(project.state().drumSamples)).toEqual([]);
  });

  it('opens the check for 15 files on the lower row, and none goes to the other row', async () => {
    const project = kit(),
      names = Array.from({ length: 15 }, (_, index) => `Loop ${index + 1}`);
    project.add(names, { drumPads: LOWER });
    expect(await screen.findByText(/more files than places/)).toBeInTheDocument();
    expect(names.map((name) => place(name).value)).toEqual([
      ...LOWER.map((pad) => `pad:${pad}`),
      'unassigned',
    ]);
    fireEvent.click(screen.getByRole('button', { name: 'Add 15 sounds' }));
    await waitFor(() => expect(Object.keys(project.pads())).toHaveLength(14));
    expect(project.line()).toBe('14 sounds are on pads. 1 sound kept without a pad.');
  });

  it('puts 14 files on the lower row at once', async () => {
    const project = kit();
    project.add(
      LOWER.map((pad) => `Loop ${pad + 1}`),
      { drumPads: LOWER },
    );
    await waitFor(() =>
      expect(project.pads()).toEqual(
        Object.fromEntries(LOWER.map((pad) => [pad + 1, `Loop ${pad + 1}`])),
      ),
    );
    expect(project.line()).toBe('14 sounds are on pads.');
  });

  it('opens the check for more sounds than free pads', async () => {
    const project = kit();
    project.add(Array.from({ length: 25 }, (_, index) => `Loop ${index + 1}`));
    expect(await screen.findByText(/^No pad is free/)).toBeInTheDocument();
    expect(place('Loop 25')).toHaveValue('unassigned');
    expect(project.pads()).toEqual({});
  });

  it('looks at files first when that is chosen, remembers it, and one file can be left out', async () => {
    const project = kit();
    expect(look()).not.toBeChecked();
    fireEvent.click(look());
    expect(cookieUtils.getCookie(COOKIE_KEYS.LOOK_AT_FILES)).toBe('true');
    project.add(['Kick', 'Loop', 'Snare']);
    expect(await screen.findByText(/^By order only/)).toBeInTheDocument();
    fireEvent.click(screen.getByLabelText('Include Loop.wav'));
    fireEvent.click(screen.getByRole('button', { name: 'Add 2 sounds' }));
    await waitFor(() => expect(project.pads()).toEqual({ 1: 'Kick', 3: 'Snare' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Done' }));
    project.add(['Clap'], { drumPads: [5] });
    expect(await screen.findByRole('combobox', { name: 'Destination for Clap.wav' })).toHaveValue(
      'pad:5',
    );
  });

  it('looks at the pads again when the sounds are added', async () => {
    const project = kit();
    fireEvent.click(look());
    project.add(['Kick']);
    await screen.findByLabelText('Include Kick.wav');
    project.load(0, 'late');
    fireEvent.click(screen.getByRole('button', { name: 'Add 1 sound' }));
    expect(await screen.findByRole('alert')).toHaveTextContent(/occupied/);
    expect(project.pads()).toEqual({ 1: 'late' });
    // The window says it, so nothing is left of it beside the good news that follows.
    fireEvent.change(place('Kick'), { target: { value: 'pad:1' } });
    fireEvent.click(screen.getByRole('button', { name: 'Add 1 sound' }));
    await waitFor(() => expect(project.pads()).toEqual({ 1: 'late', 2: 'Kick' }));
    expect(project.state().notifications.map(({ title }) => title)).toEqual(['audio imported']);
  });
});

describe('files for an instrument', () => {
  const multi = { instrument: 'multisample' as const };
  const row = (name: string) =>
    within(screen.getByLabelText(`Include ${name}.wav`).closest('li') as HTMLElement);

  it('gives four files with a clear pitch their keys, so one click adds them', async () => {
    const project = kit();
    hear({ low: 48, mid: 60, high: 72, top: 84 });
    project.add(['low', 'mid', 'high', 'top'], multi);
    const add = await screen.findByRole('button', { name: 'Add 4 sounds' });
    expect(screen.queryByRole('button', { name: /Yes, assign/ })).toBeNull();
    expect(screen.getAllByText(/C3 and C4 can both mean note 60/)).toHaveLength(1);
    expect(project.keys()).toEqual({});
    fireEvent.click(add);
    await waitFor(() =>
      expect(project.keys()).toEqual({ 48: 'low', 60: 'mid', 72: 'high', 84: 'top' }),
    );
    await waitFor(() => expect(check()).toBeNull());
  });

  it('asks only for the file without a clear pitch, and one file can be left out', async () => {
    const project = kit();
    hear({ low: 48, noise: null, high: 72 });
    project.add(['low', 'noise', 'high'], multi);
    await screen.findByRole('button', { name: 'Add 2 sounds' });
    expect(row('noise').getByText(/couldn’t identify a clear note/)).toBeInTheDocument();
    fireEvent.click(screen.getByLabelText('Include high.wav'));
    fireEvent.click(screen.getByRole('button', { name: 'Add 1 sound' }));
    await waitFor(() => expect(project.keys()).toEqual({ 48: 'low' }));
  });

  it('asks about two files on one key, also when both are heard at the same moment', async () => {
    const project = kit();
    hear({ one: 60, two: 60 });
    project.add(['one', 'two'], multi);
    await screen.findByRole('button', { name: 'Add 1 sound' });
    expect(row('two').getByText(/Another file in this import/)).toBeInTheDocument();
    expect(screen.getByLabelText('Include one.wav')).toBeChecked();
    expect(screen.getByLabelText('Include two.wav')).not.toBeChecked();
    fireEvent.change(row('two').getByRole('combobox', { name: 'Assignment for two.wav' }), {
      target: { value: 'nearest' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Add 2 sounds' }));
    await waitFor(() => expect(Object.values(project.keys()).sort()).toEqual(['one', 'two']));
  });

  it('asks about a key that is taken, and changes nothing by itself', async () => {
    const project = kit();
    project.loadZone(60, 'old');
    hear({ new: 60 });
    project.add(['new'], multi);
    const assignment = await screen.findByRole('combobox', { name: 'Assignment for new.wav' });
    expect(assignment).toHaveValue('unassigned');
    expect(screen.getByRole('button', { name: 'Add sounds' })).toBeDisabled();
    expect(project.keys()).toEqual({ 60: 'old' });
  });

  it('keeps the key that a file was dropped on before any pitch that is heard', async () => {
    const project = kit();
    hear({ first: 72, second: 74 });
    project.add(['first', 'second'], { ...multi, multisampleRoot: 40 });
    fireEvent.click(await screen.findByRole('button', { name: 'Add 2 sounds' }));
    await waitFor(() => expect(project.keys()).toEqual({ 40: 'first', 74: 'second' }));
  });

  it('never changes a choice by hand when the pitch is heard late', async () => {
    const project = kit();
    let answer!: (note: { midiNote: number }) => void;
    hear({ slow: new Promise((resolve) => (answer = resolve)), quick: 72 });
    project.add(['slow', 'quick'], multi);
    expect(await screen.findByText('Listening for the note of 1 file…')).toBeInTheDocument();
    // Nothing can be added while a key can still come by itself.
    expect(screen.getByRole('button', { name: 'Add 1 sound' })).toBeDisabled();
    fireEvent.click(row('slow').getByRole('button', { name: 'Choose a key' }));
    await act(async () => answer({ midiNote: 60 }));
    expect(screen.getByLabelText('Include slow.wav')).not.toBeChecked();
    fireEvent.change(screen.getByRole('combobox', { name: 'Assign key for slow.wav' }), {
      target: { value: '41' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Add 2 sounds' }));
    await waitFor(() => expect(project.keys()).toEqual({ 41: 'slow', 72: 'quick' }));
  });

  const include = (name: string) => screen.getByLabelText(`Include ${name}.wav`);
  const assignment = (name: string) =>
    row(name).getByRole('combobox', { name: `Assignment for ${name}.wav` });
  async function chooseSection(name: string) {
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
    fireEvent.click(row(name).getByRole('button', { name: `Choose a section of ${name}.wav` }));
    fireEvent.change(row(name).getByLabelText('Playback start seconds'), {
      target: { value: String(2 / 8000) },
    });
    fireEvent.change(row(name).getByLabelText('Playback end seconds'), {
      target: { value: String(6 / 8000) },
    });
    fireEvent.click(row(name).getByRole('button', { name: 'Use this section' }));
    await act(async () => {});
  }

  it('keeps Replace on a key when a section with another note is chosen after it', async () => {
    const project = kit();
    project.loadZone(60, 'old');
    hear({ new: 60, section: 62 });
    project.add(['new'], multi);
    await screen.findByRole('combobox', { name: 'Assignment for new.wav' });
    fireEvent.change(assignment('new'), { target: { value: 'replace' } });
    await chooseSection('new');
    expect(assignment('new')).toHaveValue('replace');
    expect(include('new')).toBeChecked();
    fireEvent.click(screen.getByRole('button', { name: 'Add 1 sound' }));
    await waitFor(() => expect(project.keys()).toEqual({ 60: 'new' }));
  });

  it('leaves a file out that was unticked, also when a section gives it another key', async () => {
    const project = kit();
    hear({ one: 60, two: 64, section: 67 });
    project.add(['one', 'two'], multi);
    await screen.findByRole('button', { name: 'Add 2 sounds' });
    fireEvent.click(include('one'));
    await chooseSection('one');
    expect(await row('one').findByText('Assigned to G3')).toBeInTheDocument();
    expect(include('one')).not.toBeChecked();
    // Choosing a key by hand is a new decision about the file.
    fireEvent.click(row('one').getByRole('button', { name: 'Change' }));
    fireEvent.change(screen.getByRole('combobox', { name: 'Assign key for one.wav' }), {
      target: { value: '70' },
    });
    expect(include('one')).toBeChecked();
  });

  it('keeps a key that was chosen while the app still listened', async () => {
    const project = kit();
    let answer!: (note: { midiNote: number }) => void;
    hear({ slow: new Promise((resolve) => (answer = resolve)) });
    project.add(['slow'], multi);
    fireEvent.click(await screen.findByRole('button', { name: 'Choose a key' }));
    fireEvent.change(screen.getByRole('combobox', { name: 'Assign key for slow.wav' }), {
      target: { value: '41' },
    });
    await act(async () => answer({ midiNote: 60 }));
    fireEvent.click(screen.getByRole('button', { name: 'Add 1 sound' }));
    await waitFor(() => expect(project.keys()).toEqual({ 41: 'slow' }));
  });

  it.each([
    ['is left out', () => fireEvent.click(include('one'))],
    [
      'gets another key',
      () => {
        fireEvent.click(row('one').getByRole('button', { name: 'Change' }));
        fireEvent.change(screen.getByRole('combobox', { name: 'Assign key for one.wav' }), {
          target: { value: '62' },
        });
      },
    ],
  ])('gives the second of two files on one key that key when the first %s', async (_, change) => {
    const project = kit();
    hear({ one: 60, two: 60, three: 60 });
    project.add(['one', 'two', 'three'], multi);
    await screen.findByRole('button', { name: 'Add 1 sound' });
    change();
    expect(include('two')).toBeChecked();
    expect(row('two').queryByText(/Another file in this import/)).toBeNull();
    // The key is free only once.
    expect(include('three')).not.toBeChecked();
    expect(row('three').getByText(/Another file in this import/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /^Add \d sounds?$/ }));
    await waitFor(() => expect(project.keys()).toMatchObject({ 60: 'two' }));
    // Now it is a sound of the instrument that has the key, so it can be replaced.
    expect(row('three').getByText(/already has a sound assigned/)).toBeInTheDocument();
  });

  it.each([
    ['gets it when that one is left out', false],
    ['stays left out if its own tick was taken off', true],
  ])('a file that is assigned to the key of another one %s', async (_, unticked) => {
    const project = kit();
    hear({ one: 60, two: 60, three: 62 });
    project.add(['one', 'two', 'three'], multi);
    await screen.findByRole('button', { name: 'Add 2 sounds' });
    if (unticked) {
      // It has the key for a while, so that there is a tick to take off.
      fireEvent.click(include('one'));
      fireEvent.click(include('two'));
      fireEvent.click(include('one'));
      fireEvent.change(assignment('two'), { target: { value: 'unassigned' } });
    }
    fireEvent.change(assignment('two'), { target: { value: 'root' } });
    expect(row('two').getByText(/Another file in this import/)).toBeInTheDocument();
    expect(include('two')).not.toBeChecked();
    fireEvent.click(include('one'));
    if (unticked) return expect(include('two')).not.toBeChecked();
    expect(include('two')).toBeChecked();
    expect(row('two').queryByText(/Another file in this import/)).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Add 2 sounds' }));
    await waitFor(() => expect(project.keys()).toEqual({ 60: 'two', 62: 'three' }));
  });

  it('keeps a key that a person chose for a waiting file, also from one that is heard later', async () => {
    const project = kit();
    let answer!: (note: { midiNote: number }) => void;
    hear({ one: 60, two: 60, late: new Promise((resolve) => (answer = resolve)) });
    project.add(['one', 'two', 'late'], multi);
    await screen.findByText('Listening for the note of 1 file…');
    fireEvent.change(assignment('two'), { target: { value: 'root' } });
    fireEvent.click(include('one'));
    await act(async () => answer({ midiNote: 60 }));
    expect(include('two')).toBeChecked();
    expect(include('late')).not.toBeChecked();
    expect(row('late').getByText(/Another file in this import/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Add 1 sound' }));
    await waitFor(() => expect(project.keys()).toEqual({ 60: 'two' }));
  });

  it('does not offer the key that a waiting file was given as the nearest free one', async () => {
    const project = kit();
    let answer!: (note: { midiNote: number }) => void;
    hear({
      one: 60,
      two: 60,
      three: 61,
      four: 61,
      late: new Promise((resolve) => (answer = resolve)),
    });
    project.add(['one', 'two', 'three', 'four', 'late'], multi);
    await screen.findByText('Listening for the note of 1 file…');
    fireEvent.change(assignment('two'), { target: { value: 'root' } });
    fireEvent.click(include('one'));
    fireEvent.change(assignment('four'), { target: { value: 'nearest' } });
    await act(async () => answer({ midiNote: 72 }));
    expect(include('two')).toBeChecked();
    fireEvent.click(screen.getByRole('button', { name: 'Add 4 sounds' }));
    await waitFor(() =>
      expect(project.keys()).toEqual({ 60: 'two', 61: 'three', 62: 'four', 72: 'late' }),
    );
  });

  it('gives a free key to the file it was chosen for before one that was only heard there', async () => {
    const project = kit();
    hear({ one: 60, two: 60, three: 60 });
    project.add(['one', 'two', 'three'], multi);
    await screen.findByRole('button', { name: 'Add 1 sound' });
    fireEvent.change(assignment('three'), { target: { value: 'root' } });
    fireEvent.click(include('one'));
    expect(include('three')).toBeChecked();
    expect(include('two')).not.toBeChecked();
  });

  it('does not give a key away while the file that has it is heard again', async () => {
    const project = kit();
    let answer!: (note: { midiNote: number }) => void;
    hear({ one: 60, two: 60, section: new Promise((resolve) => (answer = resolve)) });
    project.add(['one', 'two'], multi);
    await screen.findByRole('button', { name: 'Add 1 sound' });
    await chooseSection('one');
    expect(include('two')).not.toBeChecked();
    await act(async () => answer({ midiNote: 60 }));
    expect(include('one')).toBeChecked();
    expect(include('two')).not.toBeChecked();
  });

  it('puts the focus on the line that says what is left after Add', async () => {
    const project = kit();
    hear({ low: 48, noise: null });
    project.add(['low', 'noise'], multi);
    fireEvent.click(await screen.findByRole('button', { name: 'Add 1 sound' }));
    expect(await screen.findByText(/^1 added; 1 not added\./)).toHaveFocus();
  });
});

describe('the focus after the window', () => {
  /** A button that adds files, and the heading of the screen that they come to. */
  function Editor({ instrument }: { instrument: 'drum' | 'multisample' }) {
    const intake = useAudioImport();
    return (
      <>
        <h1 tabIndex={-1} data-editor-heading>
          your drum kit
        </h1>
        <button onClick={() => intake!.beginFiles([new File(['x'], 'one.wav')], { instrument })}>
          Add files
        </button>
      </>
    );
  }
  const open = async (instrument: 'drum' | 'multisample') => {
    prepareByName();
    if (instrument === 'multisample') hear({ one: 60 });
    render(
      <AppContextProvider>
        <AudioImportProvider>
          <Editor instrument={instrument} />
        </AudioImportProvider>
      </AppContextProvider>,
    );
    const opener = screen.getByRole('button', { name: 'Add files' }),
      heading = screen.getByRole('heading', { name: 'your drum kit' }),
      focused = vi.fn();
    opener.addEventListener('focus', focused);
    await userEvent.click(opener);
    focused.mockClear();
    return { opener, heading, focused };
  };

  it('is on the heading once everything was added, and nowhere else in between', async () => {
    const { heading, focused } = await open('drum');
    await waitFor(() => expect(check()).toBeNull());
    await waitFor(() => expect(heading).toHaveFocus());
    expect(focused).not.toHaveBeenCalled();
  });

  it('goes back to the opener after Cancel, also when one file was added without a window before', async () => {
    const project = kit(),
      opener = look();
    project.add(['Kick'], { drumPads: [0] });
    await waitFor(() => expect(project.pads()).toEqual({ 1: 'Kick' }));
    await userEvent.click(opener);
    project.add(['Snare']);
    await userEvent.click(await screen.findByRole('button', { name: 'Cancel import' }));
    await waitFor(() => expect(opener).toHaveFocus());
  });

  it('is on the heading after Add in the check, and on what opened it after Cancel', async () => {
    const { opener, heading, focused } = await open('multisample');
    const add = { name: 'Add 1 sound' };
    await screen.findByRole('button', add);
    await userEvent.click(screen.getByRole('button', { name: 'Cancel import' }));
    await waitFor(() => expect(opener).toHaveFocus());
    await userEvent.click(opener);
    focused.mockClear();
    await userEvent.click(await screen.findByRole('button', add));
    await waitFor(() => expect(heading).toHaveFocus());
    expect(focused).not.toHaveBeenCalled();
    // The next Cancel gives it back to the opener again.
    await userEvent.click(opener);
    await userEvent.click(await screen.findByRole('button', { name: 'Cancel import' }));
    await waitFor(() => expect(opener).toHaveFocus());
  });
});

describe('the window', () => {
  it.each([
    ['Add sounds to your kit', { instrument: 'drum' as const }],
    ['Add audio to your instrument', { instrument: 'multisample' as const }],
  ])('is called “%s” from the first moment', async (name, intent) => {
    const project = kit();
    mocked.prepare.mockReturnValue(new Promise(() => {}));
    project.add(['one', 'two'], intent);
    expect(await screen.findByRole('heading', { name })).toBeInTheDocument();
  });

  it.each(['drum', 'multisample'] as const)(
    'says nothing after Cancel, because the person knows it (%s)',
    async (instrument) => {
      const project = kit();
      mocked.prepare.mockReturnValue(new Promise(() => {}));
      project.add(['one', 'two'], { instrument });
      fireEvent.click(await screen.findByRole('button', { name: 'Cancel import' }));
      expect(check()).toBeNull();
      expect(project.state().notifications).toEqual([]);
    },
  );
});
