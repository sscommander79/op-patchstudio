import 'fake-indexeddb/auto';
import { createHash } from 'node:crypto';
import {
  act,
  cleanup,
  fireEvent,
  render,
  renderHook,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import { useEffect, useState } from 'react';
import JSZip from 'jszip';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ProjectToolbar } from '../../components/common/ProjectToolbar';
import { AppContextProvider, initialState, useAppContext } from '../../context/AppContext';
import { indexedDB, type PresetSummary } from '../../utils/indexedDB';
import { downloadBlob } from '../../utils/patchGeneration';
import { createProjectSnapshot, type RestoredProject } from '../../utils/projectSerialization';
import { sessionStorageIndexedDB } from '../../utils/sessionStorageIndexedDB';
import { duplicateZone } from '../fixtures/n5aLegacyDuplicates';

vi.mock('../../utils/patchGeneration', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../utils/patchGeneration')>()),
  downloadBlob: vi.fn(),
}));

type Instrument = 'drum' | 'multisample';
type Settings = { presetName: string; renameFiles: boolean; filenameSeparator: ' ' | '-' };

function project(settings: Partial<Settings>): RestoredProject {
  const snapshot = createProjectSnapshot(initialState),
    { loopStart: _start, loopEnd: _end, rootNote: _root, ...sound } = duplicateZone('boom.wav'),
    pad = { ...initialState.drumSamples[0], ...sound, originalIndex: 0 },
    // As in the files, so that nothing has to be converted here.
    keep = { ...settings, sampleRate: 0, bitDepth: 0, channels: 0 };
  return {
    ...snapshot,
    drumSettings: { ...snapshot.drumSettings, ...keep },
    // Looping is as in every project from before: on, and without a note of who has set it.
    multisampleSettings: {
      ...snapshot.multisampleSettings,
      ...keep,
      loopEnabled: true,
      loopSetBy: undefined,
    },
    drumSamples: [pad],
    multisampleFiles: [duplicateZone('low.wav', 48), duplicateZone('high.wav', 60)],
  };
}

function Page({ instrument, open }: { instrument: Instrument; open: RestoredProject }) {
  const { state, dispatch } = useAppContext(),
    [away, setAway] = useState(false);
  // The controls are those of the instrument that is on the screen.
  useEffect(() => dispatch({ type: 'SET_TAB', payload: instrument }), [dispatch, instrument]);
  const { presetName } = instrument === 'drum' ? state.drumSettings : state.multisampleSettings;
  return (
    <>
      <button onClick={() => dispatch({ type: 'IMPORT_PROJECT', payload: open })}>open it</button>
      <button onClick={() => setAway(true)}>go to another page</button>
      <input
        aria-label="name on another page"
        onChange={({ target }) =>
          dispatch({
            type: instrument === 'drum' ? 'SET_DRUM_PRESET_NAME' : 'SET_MULTISAMPLE_PRESET_NAME',
            payload: target.value,
          })
        }
      />
      {!away && <ProjectToolbar />}
      <output aria-label="project name">{JSON.stringify(presetName)}</output>
      <output aria-label="project error">{state.error}</output>
    </>
  );
}

const LABEL = 'Download for OP-XY';
const projectName = () => JSON.parse(screen.getByLabelText('project name').textContent!) as string;

async function openWindow(instrument: Instrument, settings: Partial<Settings>) {
  render(
    <AppContextProvider>
      <Page instrument={instrument} open={project(settings)} />
    </AppContextProvider>,
  );
  fireEvent.click(screen.getByRole('button', { name: 'open it' }));
  await waitFor(() => expect(projectName()).toBe(settings.presetName ?? ''));
  fireEvent.click(screen.getByRole('button', { name: LABEL }));
  return screen.getByRole('dialog', { name: LABEL });
}

/** What the browser was given: the name of the ZIP file, and everything in it. */
async function download(dialog: HTMLElement) {
  vi.mocked(downloadBlob).mockClear();
  fireEvent.click(within(dialog).getByRole('button', { name: LABEL }));
  await waitFor(() => expect(downloadBlob).toHaveBeenCalledOnce());
  const [blob, filename] = vi.mocked(downloadBlob).mock.calls[0],
    zip = await JSZip.loadAsync(await blob.arrayBuffer()),
    entries = await Promise.all(
      Object.keys(zip.files)
        .sort()
        .map(async (path) => {
          const bytes = await zip.file(path)!.async('uint8array');
          return [path, createHash('sha256').update(bytes).digest('hex')] as const;
        }),
    ),
    patch: { name: string; regions: { sample: string }[] } = JSON.parse(
      await zip.file('patch.json')!.async('string'),
    );
  await within(dialog).findByRole('status', { name: 'Preset download status' });
  return { filename, patch, entries };
}

const files = {
  drum: { sources: ['boom.wav'], ends: ['KD1.wav'] },
  multisample: { sources: ['high.wav', 'low.wav'], ends: ['C2.wav', 'C3.wav'] },
};
const cases = (['drum', 'multisample'] as const).flatMap((instrument) =>
  [false, true].map((renameFiles) => ({ instrument, renameFiles })),
);

beforeEach(async () => {
  vi.mocked(downloadBlob).mockClear();
  await indexedDB.clearAll();
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

async function saveInLibrary(name: string) {
  await indexedDB.savePreset({
    id: name,
    name,
    type: 'drum',
    data: {},
    createdAt: 1,
    updatedAt: 1,
    isFavorite: false,
  });
}

/** A Library that answers when it is told to. */
function slowLibrary() {
  let answer!: (names: string[]) => Promise<void>;
  vi.spyOn(indexedDB, 'getPresetSummaries').mockReturnValueOnce(
    new Promise((resolve) => {
      answer = (names) =>
        act(async () => resolve(names.map((name) => ({ name })) as PresetSummary[]));
    }),
  );
  return answer;
}

describe('the name in the field is the name', () => {
  it.each(['drum', 'multisample'] as const)(
    'with a Library that never answers, or answers after the download (%s)',
    async (instrument) => {
      const plain = instrument === 'drum' ? 'Drum kit' : 'Instrument';
      const answer = slowLibrary();
      const dialog = await openWindow(instrument, { presetName: '' });
      expect(within(dialog).getByLabelText('Name')).toHaveValue(plain);
      expect((await download(dialog)).filename).toBe(`${plain}.preset.zip`);
      await answer([plain]);
      expect(within(dialog).getByLabelText('Name')).toHaveValue(plain);
      expect(projectName()).toBe(plain);
    },
  );

  it('with an answer that comes while a name is typed', async () => {
    const answer = slowLibrary();
    const dialog = await openWindow('drum', { presetName: '' });
    fireEvent.change(within(dialog).getByLabelText('Name'), { target: { value: 'Mine' } });
    await answer(['Drum kit']);
    expect(within(dialog).getByLabelText('Name')).toHaveValue('Mine');
  });

  it('with an answer that comes after Escape and another project', async () => {
    const answer = slowLibrary();
    const dialog = await openWindow('drum', { presetName: '' });
    fireEvent.click(within(dialog).getByRole('button', { name: LABEL }));
    fireEvent.keyDown(document.activeElement ?? document.body, { key: 'Escape' });
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'open it' }));
    expect(projectName()).toBe('');
    await answer([]);
    expect(projectName()).toBe('');
    await waitFor(() => expect(downloadBlob).toHaveBeenCalledOnce());
    expect(vi.mocked(downloadBlob).mock.calls[0][1]).toBe('Drum kit.preset.zip');
  });
});

describe('the one name of a download', () => {
  it.each(cases)(
    'is given to a project without one, its ZIP, folder and files ($instrument, rename $renameFiles)',
    async ({ instrument, renameFiles }) => {
      const plain = instrument === 'drum' ? 'Drum kit' : 'Instrument';
      await saveInLibrary(plain);
      const dialog = await openWindow(instrument, { presetName: '', renameFiles });
      const wanted = `${plain} 2`;
      await waitFor(() => expect(within(dialog).getByLabelText('Name')).toHaveValue(wanted));
      expect(projectName()).toBe('');

      const { filename, patch, entries } = await download(dialog);
      expect(projectName()).toBe(wanted);
      expect(filename).toBe(`${wanted}.preset.zip`);
      expect(patch.name).toBe(wanted);
      expect(within(dialog).getByText(`${wanted}.preset`)).toBeVisible();
      const { sources, ends } = files[instrument];
      const names = renameFiles ? ends.map((end) => `${wanted} ${end}`) : sources;
      expect(patch.regions.map(({ sample }) => sample).sort()).toEqual(names);
      expect(entries.map(([path]) => path)).toEqual([...names, 'patch.json'].sort());
    },
  );

  it.each([
    ['drum', 'Drum kit'],
    ['multisample', 'Instrument'],
  ] as const)(
    'is given by Save as well to a project without one (%s)',
    async (instrument, plain) => {
      await saveInLibrary(plain);
      fireEvent.click(
        within(await openWindow(instrument, { presetName: ' ' })).getByRole('button', {
          name: 'Close',
        }),
      );
      const save = screen.getByRole('button', { name: 'Save' });
      fireEvent.click(save);
      expect(await screen.findByText(new RegExp(`“${plain} 2” to the library`))).toBeVisible();
      expect(projectName()).toBe(`${plain} 2`);
      const saved = (await indexedDB.getAllPresets()).find(({ name }) => name === `${plain} 2`)!;
      expect(JSON.stringify(saved.data)).toContain(`"presetName":"${plain} 2"`);
    },
  );

  it.each(cases)(
    'is the typed one, without a number of the app ($instrument, rename $renameFiles)',
    async ({ instrument, renameFiles }) => {
      await saveInLibrary('Night bus');
      const dialog = await openWindow(instrument, { presetName: 'Old', renameFiles });
      fireEvent.change(within(dialog).getByLabelText('Name'), { target: { value: ' Night bus ' } });
      expect(projectName()).toBe('Old');
      const { filename, patch } = await download(dialog);
      expect(projectName()).toBe('Night bus');
      expect(filename).toBe('Night bus.preset.zip');
      expect(patch.name).toBe('Night bus');
      const { sources, ends } = files[instrument];
      expect(patch.regions.map(({ sample }) => sample).sort()).toEqual(
        renameFiles ? ends.map((end) => `Night bus ${end}`) : sources,
      );
    },
  );

  it.each(cases)(
    'is only a draft until the download ($instrument, rename $renameFiles)',
    async ({ instrument, renameFiles }) => {
      const undo = () => screen.getByRole('button', { name: 'Undo' });
      const dialog = await openWindow(instrument, { presetName: '', renameFiles });
      const steps = async () => {
        let count = 0;
        for (; !(undo() as HTMLButtonElement).disabled; count += 1) fireEvent.click(undo());
        return count;
      };
      fireEvent.change(within(dialog).getByLabelText('Name'), { target: { value: 'Not yet' } });
      const button = within(dialog).getByRole('button', { name: LABEL });
      expect(button).toBeEnabled();
      fireEvent.change(within(dialog).getByLabelText('Name'), { target: { value: ' ' } });
      expect(within(dialog).getByRole('alert')).toHaveTextContent('Give the preset a name.');
      expect(button).toBeDisabled();
      fireEvent.click(within(dialog).getByRole('button', { name: 'Close' }));
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
      expect(projectName()).toBe('');
      // The one step is the opening of the project.
      expect(await steps()).toBe(1);
      expect(downloadBlob).not.toHaveBeenCalled();
    },
  );

  it.each(cases)(
    'is a name that a folder can have ($instrument, rename $renameFiles)',
    async ({ instrument, renameFiles }) => {
      const dialog = await openWindow(instrument, { presetName: 'Old', renameFiles });
      const field = within(dialog).getByLabelText('Name');
      for (const typed of ['///', 'con']) {
        fireEvent.change(field, { target: { value: typed } });
        expect(within(dialog).getByRole('alert')).toHaveTextContent(
          'A folder on the OP-XY cannot have this name. Choose another one.',
        );
        fireEvent.click(within(dialog).getByRole('button', { name: LABEL }));
      }
      expect(projectName()).toBe('Old');
      expect(downloadBlob).not.toHaveBeenCalled();

      fireEvent.change(field, { target: { value: 'A/B' } });
      const { filename, patch } = await download(dialog);
      expect(field).toHaveValue('AB');
      expect(projectName()).toBe('AB');
      expect(filename).toBe('AB.preset.zip');
      expect(patch.name).toBe('AB');
      expect(within(dialog).getByText('AB.preset')).toBeVisible();
      const { sources, ends } = files[instrument];
      expect(patch.regions.map(({ sample }) => sample).sort()).toEqual(
        renameFiles ? ends.map((end) => `AB ${end}`) : sources,
      );
    },
  );

  it('stays the one of the project when that is typed again, also if no folder can have it', async () => {
    const dialog = await openWindow('drum', { presetName: 'A/B' });
    const field = within(dialog).getByLabelText('Name');
    fireEvent.change(field, { target: { value: 'A/' } });
    fireEvent.change(field, { target: { value: 'A/B' } });
    expect((await download(dialog)).filename).toBe('A/B.preset.zip');
    // Nobody finds a folder with that name, so the steps do not promise one.
    const steps = within(dialog).getByRole('region', { name: 'Copy to OP-XY' });
    expect(steps).toHaveTextContent('It becomes a folder whose name ends in .preset.');
    expect(steps).not.toHaveTextContent('A/B');
    expect(projectName()).toBe('A/B');
  });
});

describe.each(['drum', 'multisample'] as const)('Save without a name (%s)', (instrument) => {
  const plain = instrument === 'drum' ? 'Drum kit' : 'Instrument',
    page = (presetName = '') => {
      const { container } = render(
          <AppContextProvider>
            <Page instrument={instrument} open={project({ presetName })} />
          </AppContextProvider>,
        ),
        view = within(container);
      fireEvent.click(view.getByRole('button', { name: 'open it' }));
      return {
        ...view,
        press: (name: string) => fireEvent.click(view.getByRole('button', { name })),
        name: () => JSON.parse(view.getByLabelText('project name').textContent!) as string,
      };
    },
    saved = async () =>
      (await indexedDB.getAllPresets())
        .map(({ name, data }) => {
          const { drumSettings, multisampleSettings } = data as Partial<RestoredProject>;
          return [name, (drumSettings ?? multisampleSettings)?.presetName] as const;
        })
        .sort(([a], [b]) => (a < b ? -1 : 1));
  /** Holds back the end of a save, whose preset is stored already. */
  function slowSave() {
    let end!: () => Promise<void>;
    vi.spyOn(sessionStorageIndexedDB, 'markSessionAsSavedToLibrary').mockReturnValueOnce(
      new Promise((resolve) => {
        end = () => act(async () => resolve());
      }),
    );
    return { end, stored: () => waitFor(async () => expect(await saved()).toHaveLength(1)) };
  }

  it('gives two saves at once two names, each to its project and into its message', async () => {
    const tabs = [page(), page()];
    tabs.forEach(({ press }) => press('Save'));
    for (const tab of tabs) {
      await waitFor(() => expect(tab.name()).toMatch(/./));
      expect(tab.getByText(new RegExp(`“${tab.name()}” to the library`))).toBeInTheDocument();
    }
    expect(tabs.map(({ name }) => name()).sort()).toEqual([plain, `${plain} 2`]);
    expect(await saved()).toEqual([
      [plain, plain],
      [`${plain} 2`, `${plain} 2`],
    ]);
  });

  it.each([
    ['the same project', []],
    ['another project', ['open it']],
  ])('names nothing once the toolbar has gone, in %s', async (_, then) => {
    const { end, stored } = slowSave(),
      { press, name } = page();
    press('Save');
    await stored();
    ['go to another page', ...then].forEach(press);
    await end();
    expect(name()).toBe('');
  });

  it('names neither another project nor one that has got a name', async () => {
    for (const change of ['project', 'name'] as const) {
      const { end } = slowSave(),
        view = page();
      view.press('Save');
      await waitFor(async () => expect((await saved()).length).toBeGreaterThan(0));
      // In the moment of the answer, before the toolbar has seen it.
      await act(async () => {
        if (change === 'project') view.press('open it');
        else
          fireEvent.change(view.getByLabelText('name on another page'), {
            target: { value: 'Mine' },
          });
        await end();
      });
      expect(view.name()).toBe(change === 'project' ? '' : 'Mine');
      cleanup();
    }
  });

  it('is not named by an answer that is reduced after the project changed', () => {
    const { result } = renderHook(useAppContext, { wrapper: AppContextProvider }),
      { state, dispatch } = result.current,
      settings = instrument === 'drum' ? 'drumSettings' : 'multisampleSettings',
      type = instrument === 'drum' ? 'SET_DRUM_PRESET_NAME' : 'SET_MULTISAMPLE_PRESET_NAME',
      answer = { type, payload: plain, projectGeneration: state.projectGeneration ?? 0 } as const,
      name = () => result.current.state[settings].presetName;
    act(() => {
      dispatch({ type, payload: 'Mine' });
      dispatch(answer);
    });
    expect(name()).toBe('Mine');
    act(() => {
      dispatch({ type: 'IMPORT_PROJECT', payload: project({ presetName: '' }) });
      dispatch(answer);
    });
    expect(name()).toBe('');
    act(() => dispatch({ ...answer, projectGeneration: result.current.state.projectGeneration }));
    expect(name()).toBe(plain);
  });

  it('tells it when the Library cannot be written, and names nothing', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.spyOn(indexedDB, 'addNamedPreset').mockResolvedValue({
      status: 'failed',
      error: new Error('disk full'),
    });
    const { press, name, findByText } = page();
    press('Save');
    await findByText('failed to save preset to library');
    expect(name()).toBe('');
  });
});

it.each(['drum', 'multisample'] as const)(
  'a download that fails late says nothing in the next project (%s)',
  async (instrument) => {
    const fails = () => {
      throw new Error('disk full');
    };
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const dialog = await openWindow(instrument, { presetName: 'Old' });
    vi.mocked(downloadBlob).mockImplementationOnce(fails);
    fireEvent.click(within(dialog).getByRole('button', { name: LABEL }));
    // The window tells it, as long as it is there.
    expect(await within(dialog).findByRole('alert')).toHaveTextContent(
      'The preset could not be made: disk full',
    );
    vi.mocked(downloadBlob).mockClear();
    vi.mocked(downloadBlob).mockImplementationOnce(fails);
    fireEvent.click(within(dialog).getByRole('button', { name: LABEL }));
    fireEvent.click(within(dialog).getByRole('button', { name: 'Close' }));
    fireEvent.click(screen.getByRole('button', { name: 'open it' }));
    await waitFor(() => expect(downloadBlob).toHaveBeenCalledOnce());
    await act(async () => {});
    expect(screen.getByLabelText('project error')).toBeEmptyDOMElement();
  },
);

// Taken from the window of 03f26d3, before the name became a draft, with these same projects:
// SHA-256 of [ZIP name, [path, SHA-256 of its bytes] of each file].
const plainName = 'Night bus',
  // A leading tab reaches the names of the files, so the name must not be tidied on the way.
  oddName = ' \t My_kit - É/2  ';
const before: [Instrument, string, boolean, ' ' | '-', string][] = [
  [
    'drum',
    plainName,
    false,
    ' ',
    '4c1a71262b92cf79d375e5cc04ffe3ab631e3f89929bec54b071837cad4f08fc',
  ],
  [
    'drum',
    plainName,
    true,
    ' ',
    'ebc881b0b6c9fb2b4640de29bb85609f8108b2f7dcc6b73290edb2f13678d1c9',
  ],
  [
    'drum',
    plainName,
    true,
    '-',
    'b7d92ae799ac0476c0fda859629a2e6a232082daa1f6828eb421196c60d7ddd9',
  ],
  ['drum', oddName, false, ' ', '737ce0eee347c4493f3336054af6450f8d11b0705ee5250d5dc2d5d08a8a566d'],
  ['drum', oddName, true, ' ', 'def7db2d908352fe2ad8a6d4f26cba33d0cef4952c1d6bf13bc340a481b4d002'],
  ['drum', oddName, true, '-', 'e24a42d6d4dd85623e28cfc6a11f398cf9b3cc46fef8b8ba9a64f7f94c6e0183'],
  [
    'multisample',
    plainName,
    false,
    ' ',
    '738eae68f1e522cd21ff40b12c0db6cbbac9d8279687eb067492a1da40d8a981',
  ],
  [
    'multisample',
    plainName,
    true,
    ' ',
    '491dc32a8c51e36d7a7998fc45bac71a941d2b6c8ed92d0b03aa6a07448579bd',
  ],
  [
    'multisample',
    plainName,
    true,
    '-',
    '5f7049607000e362455331629c57b0d42bf36aba7c3e691711867505170c4246',
  ],
  [
    'multisample',
    oddName,
    false,
    ' ',
    'a75b1f7fa8b947ec9098dfeadf821db2fc7288ab72b4b80a963249cd2e9f25bd',
  ],
  [
    'multisample',
    oddName,
    true,
    ' ',
    '13af60bd95acc278176c6a37051e94c6fa24f9b20d3cadcbddcda21184d1cd21',
  ],
  [
    'multisample',
    oddName,
    true,
    '-',
    'a2027c5583fffa6d829eee26ff9edd24ab822b40d0a16a8a9d0b3b8a56eeed07',
  ],
];

it.each(before)(
  'a project that has a name exports the same bytes as before (%s “%s”, rename %s “%s”)',
  async (instrument, presetName, renameFiles, filenameSeparator, digest) => {
    // A saved preset with the same name does not change it either.
    await saveInLibrary(presetName.trim());
    const dialog = await openWindow(instrument, { presetName, renameFiles, filenameSeparator });
    const { filename, entries } = await download(dialog);
    expect(projectName()).toBe(presetName);
    expect(
      createHash('sha256')
        .update(JSON.stringify([filename, entries]))
        .digest('hex'),
    ).toBe(digest);
  },
);
