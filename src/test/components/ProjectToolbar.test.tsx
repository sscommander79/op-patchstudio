import { StrictMode, useEffect } from 'react';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ProjectKeyboardShortcuts } from '../../components/common/ProjectKeyboardShortcuts';
import { ProjectToolbar } from '../../components/common/ProjectToolbar';
import { AppContextProvider, initialState, useAppContext } from '../../context/AppContext';
import * as projectArchive from '../../utils/projectArchive';
import { createProjectSnapshot, type RestoredProject } from '../../utils/projectSerialization';

const { generateDrumPatchFile, generateMultisamplePatchFile } = vi.hoisted(() => ({
  generateDrumPatchFile: vi.fn().mockResolvedValue({ ok: true, filename: 'Kit.preset.zip' }),
  generateMultisamplePatchFile: vi
    .fn()
    .mockResolvedValue({ ok: true, filename: 'Keys.preset.zip' }),
}));
vi.mock('../../hooks/usePatchGeneration', () => ({
  usePatchGeneration: () => ({ generateDrumPatchFile, generateMultisamplePatchFile }),
}));

/** The controls are those of the instrument that is on the screen. */
function OnTab({ instrument }: { instrument: 'drum' | 'multisample' }) {
  const { dispatch } = useAppContext();
  useEffect(() => dispatch({ type: 'SET_TAB', payload: instrument }), [dispatch, instrument]);
  return null;
}

function Harness({ seconds = 0.1 }: { seconds?: number }) {
  const { state, dispatch } = useAppContext();
  const seed = (withRetained: boolean) => {
    const audioBuffer = new AudioBuffer({
      numberOfChannels: 1,
      length: Math.round(44100 * seconds),
      sampleRate: 44100,
    });
    const sample = {
      ...state.drumSamples[0],
      file: new File(['x'], 'kick.wav'),
      audioBuffer,
      name: 'kick',
      isLoaded: true,
      isAssigned: true,
      assignedKey: 0,
      outPoint: 0.1,
      originalBitDepth: 16,
      originalSampleRate: 44100,
    };
    const retained = {
      ...sample,
      file: new File(['y'], 'source.wav'),
      name: 'source',
      isAssigned: false,
      assignedKey: undefined,
    };
    dispatch({
      type: 'BATCH_EDIT',
      payload: [
        { type: 'STORE_DRUM_SAMPLE_ASSET', payload: { sample, targetKeyIndex: 0 } },
        ...(withRetained
          ? [
              {
                type: 'STORE_DRUM_SAMPLE_ASSET' as const,
                payload: { sample: retained, targetKeyIndex: null },
              },
            ]
          : []),
      ],
    });
  };
  return (
    <>
      <ProjectKeyboardShortcuts />
      <ProjectToolbar onRetrySave={vi.fn()} />
      <output aria-label="project name">{state.drumSettings.presetName}</output>
      <button onClick={() => dispatch({ type: 'SET_DRUM_PRESET_NAME', payload: 'Keep me' })}>
        edit
      </button>
      <button onClick={() => seed(true)}>seed samples</button>
      <button onClick={() => seed(false)}>seed a kit</button>
    </>
  );
}

function restored(name: string): RestoredProject {
  const snapshot = createProjectSnapshot(initialState);
  return {
    ...snapshot,
    drumSettings: { ...snapshot.drumSettings, presetName: name },
    drumSamples: [],
  };
}

describe('ProjectToolbar', () => {
  afterEach(() => vi.restoreAllMocks());
  it('offers clearly labelled backup and history controls', () => {
    render(
      <AppContextProvider>
        <Harness />
      </AppContextProvider>,
    );
    expect(screen.getByRole('button', { name: 'Back up project' })).toBeEnabled();
    expect(screen.getByRole('button', { name: 'Open project' })).toBeEnabled();
    expect(screen.getByRole('button', { name: 'Undo' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Redo' })).toBeDisabled();
    fireEvent.click(screen.getByText('Project'));
    expect(screen.getByText(/project backup.*OP-XY preset/i)).toBeVisible();
  });

  it('owns the editable instrument name and opens mapped-only device preflight', async () => {
    render(
      <AppContextProvider>
        <Harness />
      </AppContextProvider>,
    );
    fireEvent.change(screen.getByRole('textbox', { name: 'Instrument name' }), {
      target: { value: 'Keep me' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'seed samples' }));
    fireEvent.click(screen.getByRole('button', { name: 'Download for OP-XY' }));

    const dialog = screen.getByRole('dialog', { name: 'Download for OP-XY' });
    expect(dialog).toHaveTextContent('1 sound, about 0.1 MB');
    expect(dialog).toHaveTextContent('1 sound has no pad and is left out. Your project keeps it.');
    fireEvent.click(within(dialog).getByText('Advanced'));
    expect(within(dialog).getByText('standard settings')).toBeVisible();
    // It does something only in files that are renamed.
    expect(screen.queryByLabelText('Between the words of a file name')).not.toBeInTheDocument();
    const include = screen.getByRole('checkbox', { name: 'Include 1 sound without a pad' });
    expect(include).not.toBeChecked();
    fireEvent.click(
      screen.getByRole('checkbox', { name: 'Rename the sound files after the preset' }),
    );
    fireEvent.change(screen.getByLabelText('Between the words of a file name'), {
      target: { value: '-' },
    });
    fireEvent.change(screen.getByLabelText('Audio format'), { target: { value: 'aiff' } });
    expect(within(dialog).getByText('3 changed')).toBeVisible();
    fireEvent.click(include);
    expect(within(dialog).getByText('4 changed')).toBeVisible();
    expect(dialog).toHaveTextContent('2 sounds, about 0.1 MB');
    fireEvent.click(include);
    const rename = screen.getByRole('checkbox', {
      name: 'Rename the sound files after the preset',
    });
    fireEvent.click(rename);
    expect(screen.queryByLabelText('Between the words of a file name')).not.toBeInTheDocument();
    expect(within(dialog).getByText('1 changed')).toBeVisible();
    fireEvent.click(rename);
    const download = within(dialog).getByRole('button', { name: 'Download for OP-XY' });
    fireEvent.click(download);
    await waitFor(() =>
      expect(generateDrumPatchFile).toHaveBeenCalledWith('Keep me', { includeUnassigned: false }),
    );
    expect(
      await within(dialog).findByRole('status', { name: 'Preset download status' }),
    ).toHaveTextContent(/asked to save Kit\.preset\.zip.*Nothing is on the OP-XY yet/);
    const steps = within(dialog).getByRole('region', { name: 'Copy to OP-XY' });
    expect(steps).toHaveTextContent('It becomes a folder named Kit.preset.');
    // What was downloaded is no longer this project after a change.
    fireEvent.change(screen.getByLabelText('Audio format'), { target: { value: 'wav' } });
    expect(steps).not.toBeInTheDocument();
  });

  it('shows one field and few words for a kit without warnings, and gives the focus back', async () => {
    render(
      <AppContextProvider>
        <Harness />
      </AppContextProvider>,
    );
    fireEvent.click(screen.getByRole('button', { name: 'seed a kit' }));
    const opener = screen.getByRole('button', { name: 'Download for OP-XY' });
    fireEvent.click(opener);
    const dialog = screen.getByRole('dialog', { name: 'Download for OP-XY' }),
      hidden = (element: Element) =>
        !!element.closest('details:not([open])') && !element.closest('summary');
    // The Library cannot be read here, which must not leave the name open.
    expect(within(dialog).getByLabelText('Name')).toHaveValue('Drum kit');
    const fields = [...dialog.querySelectorAll('input, select, textarea')];
    expect(fields.filter((field) => !hidden(field))).toHaveLength(1);
    const words: string[] = [],
      texts = document.createTreeWalker(dialog, NodeFilter.SHOW_TEXT);
    while (texts.nextNode())
      if (!hidden(texts.currentNode.parentElement!))
        words.push(...(texts.currentNode.textContent!.match(/[\p{L}\p{N}]\S*/gu) ?? []));
    expect(words.length).toBeGreaterThan(20);
    expect(words.length).toBeLessThanOrEqual(70);
    // Each way out is there once.
    expect(
      within(dialog).getAllByRole('button', { name: /close|cancel|return|overview/i }),
    ).toEqual([within(dialog).getByRole('button', { name: 'Close' })]);
    fireEvent.click(within(dialog).getByRole('button', { name: 'Close' }));
    await waitFor(() => expect(opener).toHaveFocus());
  });

  it('saves to the Library beside the download, and nowhere else', () => {
    render(
      <AppContextProvider>
        <Harness />
      </AppContextProvider>,
    );
    expect(screen.getAllByRole('button', { name: /save/i })).toEqual([
      screen.getByRole('button', { name: 'Save' }),
    ]);
    expect(screen.getByRole('button', { name: 'Save' }).parentElement).toBe(
      screen.getByRole('button', { name: 'Download for OP-XY' }).parentElement,
    );
    fireEvent.click(screen.getByText('Project'));
    expect(screen.queryByRole('button', { name: /library/i })).not.toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: 'Use these settings for new instruments' }),
    ).toBeVisible();
  });

  it.each([
    ['a kit within the limit', 1, false],
    ['a kit over the limit', 97, true],
  ])('puts Fit to size where it belongs for %s', (_kit, seconds, inView) => {
    render(
      <AppContextProvider>
        <Harness seconds={seconds} />
      </AppContextProvider>,
    );
    fireEvent.click(screen.getByRole('button', { name: 'seed a kit' }));
    fireEvent.click(screen.getByRole('button', { name: 'Download for OP-XY' }));
    const dialog = screen.getByRole('dialog', { name: 'Download for OP-XY' });
    const fit = within(dialog).getByText('Fit to size');
    expect(!fit.closest('details')).toBe(inView);
    expect(/Too large for the OP-XY\. A preset can have 8 MB\./.test(dialog.textContent!)).toBe(
      inView,
    );
    if (inView) expect(dialog).toHaveTextContent('1 sound, about 8.2 MB');
    // It is a hint: the download stays possible.
    expect(within(dialog).getByRole('button', { name: 'Download for OP-XY' })).toBeEnabled();
  });

  it('keeps preflight open with the real generation error', async () => {
    generateDrumPatchFile.mockResolvedValueOnce({ ok: false, error: 'conversion exploded' });
    render(
      <AppContextProvider>
        <Harness />
      </AppContextProvider>,
    );
    fireEvent.change(screen.getByRole('textbox', { name: 'Instrument name' }), {
      target: { value: 'Keep me' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'seed samples' }));
    fireEvent.click(screen.getByRole('button', { name: 'Download for OP-XY' }));
    fireEvent.click(
      within(screen.getByRole('dialog', { name: 'Download for OP-XY' })).getByRole('button', {
        name: 'Download for OP-XY',
      }),
    );

    expect(await screen.findByRole('alert')).toHaveTextContent('conversion exploded');
    expect(screen.getByRole('dialog', { name: 'Download for OP-XY' })).toBeVisible();
  });

  it('blocks the name, the settings and Fit to size while the files are made', async () => {
    let finish!: (result: { ok: true; filename: string }) => void;
    generateDrumPatchFile.mockReturnValueOnce(
      new Promise((resolve) => {
        finish = resolve;
      }),
    );
    render(
      <AppContextProvider>
        <Harness />
      </AppContextProvider>,
    );
    fireEvent.click(screen.getByRole('button', { name: 'seed samples' }));
    fireEvent.click(screen.getByRole('button', { name: 'Download for OP-XY' }));
    const dialog = screen.getByRole('dialog', { name: 'Download for OP-XY' });
    fireEvent.click(within(dialog).getByText('Advanced'));
    const controls = [
      within(dialog).getByLabelText('Name'),
      within(dialog).getByLabelText('Audio format'),
      ...within(dialog).getAllByRole('checkbox'),
      within(dialog).getByRole('button', { name: 'Find fit plan' }),
    ];
    expect(controls).toHaveLength(5);
    for (const control of controls) expect(control).toBeEnabled();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Download for OP-XY' }));
    for (const control of controls) expect(control).toBeDisabled();
    // The button that was pressed keeps the focus, and the window can be closed.
    expect(within(dialog).getByRole('button', { name: 'Creating…' })).toBeEnabled();
    expect(within(dialog).getByRole('button', { name: 'Close' })).toBeEnabled();
    await act(async () => finish({ ok: true, filename: 'Drum kit.preset.zip' }));
    for (const control of controls) expect(control).toBeEnabled();
  });

  it.each([
    ['sounds', 'seed samples'],
    ['settings', 'edit'],
  ])('says so when the %s change while the files are made', async (_what, change) => {
    let finish!: (result: { ok: true; filename: string }) => void;
    const slow = () =>
      generateDrumPatchFile.mockReturnValueOnce(
        new Promise((resolve) => {
          finish = resolve;
        }),
      );
    render(
      <AppContextProvider>
        <Harness />
      </AppContextProvider>,
    );
    fireEvent.click(screen.getByRole('button', { name: 'seed a kit' }));
    fireEvent.click(screen.getByRole('button', { name: 'Download for OP-XY' }));
    const dialog = screen.getByRole('dialog', { name: 'Download for OP-XY' }),
      press = () =>
        fireEvent.click(within(dialog).getByRole('button', { name: 'Download for OP-XY' })),
      told = () => within(dialog).queryByRole('status', { name: 'Preset download status' }),
      steps = () => within(dialog).queryByRole('region', { name: 'Copy to OP-XY' });

    // The change comes first: the ZIP file is older than what stands here.
    slow();
    press();
    fireEvent.click(screen.getByRole('button', { name: change }));
    await act(async () => finish({ ok: true, filename: 'Drum kit.preset.zip' }));
    expect(told()).toHaveTextContent(
      'The browser was asked to save Drum kit.preset.zip. The project changed meanwhile, and the ZIP file holds what was there before. Download again.',
    );
    expect(steps()).not.toBeInTheDocument();

    // The file comes first, and the name that the download gave is no change.
    slow();
    press();
    expect(told()).not.toBeInTheDocument();
    await act(async () => finish({ ok: true, filename: 'Drum kit.preset.zip' }));
    expect(told()).toHaveTextContent('Nothing is on the OP-XY yet.');
    expect(steps()).toBeVisible();
    fireEvent.click(screen.getByRole('button', { name: change }));
    expect(told()).not.toBeInTheDocument();
    expect(steps()).not.toBeInTheDocument();
  });

  it.each(['another project', 'the other instrument'])(
    'closes the download window for %s, and its draft is gone',
    async (change) => {
      let finish!: (value: RestoredProject) => void;
      vi.spyOn(projectArchive, 'importProjectArchive').mockReturnValueOnce(
        new Promise((resolve) => {
          finish = resolve;
        }),
      );
      const page = (instrument: 'drum' | 'multisample') => (
        <AppContextProvider>
          <Harness />
          <section aria-label="page">
            <OnTab instrument={instrument} />
            <ProjectToolbar />
          </section>
        </AppContextProvider>
      );
      const view = render(page('drum'));
      const toolbar = within(screen.getByRole('region', { name: 'page' }));
      fireEvent.change(toolbar.getByLabelText('Project backup file'), {
        target: { files: [new File(['valid'], 'slow.opstudio')] },
      });
      fireEvent.click(toolbar.getByRole('button', { name: 'Download for OP-XY' }));
      fireEvent.change(within(screen.getByRole('dialog')).getByLabelText('Name'), {
        target: { value: 'For the old one' },
      });
      if (change === 'another project') await act(async () => finish(restored('Arrived')));
      else view.rerender(page('multisample'));
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
      // Going back does not bring it back.
      if (change === 'another project')
        fireEvent.click(toolbar.getByRole('button', { name: 'Undo' }));
      else view.rerender(page('drum'));
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
      fireEvent.click(toolbar.getByRole('button', { name: 'Download for OP-XY' }));
      expect(within(screen.getByRole('dialog')).getByLabelText('Name')).toHaveValue('Drum kit');
    },
  );

  it('downloads the click-time snapshot with a deterministic extension', async () => {
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
    render(
      <AppContextProvider>
        <Harness />
      </AppContextProvider>,
    );
    fireEvent.click(screen.getByRole('button', { name: 'edit' }));
    fireEvent.click(screen.getByRole('button', { name: 'Back up project' }));
    await waitFor(() => expect(click).toHaveBeenCalledOnce());
    expect(URL.createObjectURL).toHaveBeenCalled();
    click.mockRestore();
  });

  it('shows an actionable invalid-archive error without touching current work', async () => {
    render(
      <AppContextProvider>
        <Harness />
      </AppContextProvider>,
    );
    fireEvent.click(screen.getByRole('button', { name: 'edit' }));
    const input = screen.getByLabelText('Project backup file');
    fireEvent.change(input, {
      target: { files: [new File(['not a zip'], 'broken.opstudio', { type: 'application/zip' })] },
    });
    expect(await screen.findByRole('alert')).toHaveTextContent(/could not open project/i);
    expect(screen.getByLabelText('project name')).toHaveTextContent('Keep me');
  });

  it('keeps an intervening edit when a valid slow project finishes opening', async () => {
    let finish: (project: RestoredProject) => void = () => {};
    vi.spyOn(projectArchive, 'importProjectArchive').mockReturnValueOnce(
      new Promise((resolve) => {
        finish = resolve;
      }),
    );
    render(
      <AppContextProvider>
        <Harness />
      </AppContextProvider>,
    );
    fireEvent.change(screen.getByLabelText('Project backup file'), {
      target: { files: [new File(['valid'], 'slow.opstudio')] },
    });
    fireEvent.click(screen.getByRole('button', { name: 'edit' }));
    await act(async () => finish(restored('Opened too late')));
    expect(await screen.findByRole('alert')).toHaveTextContent(
      /project changed while this backup was opening.*try again/i,
    );
    expect(screen.getByLabelText('project name')).toHaveTextContent('Keep me');
  });

  it('blocks keyboard history like the toolbar while a backup opens, then resumes Undo', async () => {
    let finish!: (value: RestoredProject) => void;
    vi.spyOn(projectArchive, 'importProjectArchive').mockReturnValueOnce(
      new Promise((resolve) => {
        finish = resolve;
      }),
    );
    render(
      <AppContextProvider>
        <Harness />
      </AppContextProvider>,
    );
    fireEvent.click(screen.getByRole('button', { name: 'edit' }));
    fireEvent.change(screen.getByLabelText('Project backup file'), {
      target: { files: [new File(['x'], 'kit.opstudio')] },
    });
    expect(screen.getByRole('button', { name: 'Undo' })).toBeDisabled();
    fireEvent.keyDown(document, { key: 'z', ctrlKey: true });
    expect(screen.getByLabelText('project name')).toHaveTextContent('Keep me');
    await act(async () => finish(restored('Opened after wait')));
    expect(screen.getByLabelText('project name')).toHaveTextContent('Opened after wait');
    fireEvent.keyDown(document, { key: 'z', ctrlKey: true });
    expect(screen.getByLabelText('project name')).toHaveTextContent('Keep me');
  });

  it('opens a valid project when musical state stayed unchanged', async () => {
    vi.spyOn(projectArchive, 'importProjectArchive').mockResolvedValueOnce(
      restored('Opened cleanly'),
    );
    render(
      <AppContextProvider>
        <Harness />
      </AppContextProvider>,
    );
    fireEvent.change(screen.getByLabelText('Project backup file'), {
      target: { files: [new File(['valid'], 'clean.opstudio')] },
    });
    expect(await screen.findByText('Opened project backup clean.opstudio')).toBeVisible();
    expect(screen.getByLabelText('project name')).toHaveTextContent('Opened cleanly');
  });

  it('opens a valid project after StrictMode replays mount effects', async () => {
    vi.spyOn(projectArchive, 'importProjectArchive').mockResolvedValueOnce(restored('Strict open'));
    render(
      <StrictMode>
        <AppContextProvider>
          <Harness />
        </AppContextProvider>
      </StrictMode>,
    );
    fireEvent.change(screen.getByLabelText('Project backup file'), {
      target: { files: [new File(['valid'], 'strict.opstudio')] },
    });
    expect(await screen.findByText('Opened project backup strict.opstudio')).toBeVisible();
    expect(screen.getByLabelText('project name')).toHaveTextContent('Strict open');
  });

  it('keeps intervening edits when a slow archive fails', async () => {
    let fail: (error: Error) => void = () => {};
    vi.spyOn(projectArchive, 'importProjectArchive').mockReturnValueOnce(
      new Promise((_resolve, reject) => {
        fail = reject;
      }),
    );
    render(
      <AppContextProvider>
        <Harness />
      </AppContextProvider>,
    );
    fireEvent.change(screen.getByLabelText('Project backup file'), {
      target: { files: [new File(['bad'], 'slow-broken.opstudio')] },
    });
    fireEvent.click(screen.getByRole('button', { name: 'edit' }));
    await act(async () => fail(new Error('archive decode failed')));
    expect(await screen.findByRole('alert')).toHaveTextContent(
      /archive decode failed.*current project was kept/i,
    );
    expect(screen.getByLabelText('project name')).toHaveTextContent('Keep me');
  });

  it('lets only the newest overlapping open request commit', async () => {
    let finishFirst: (project: RestoredProject) => void = () => {},
      finishSecond: (project: RestoredProject) => void = () => {};
    vi.spyOn(projectArchive, 'importProjectArchive')
      .mockReturnValueOnce(
        new Promise((resolve) => {
          finishFirst = resolve;
        }),
      )
      .mockReturnValueOnce(
        new Promise((resolve) => {
          finishSecond = resolve;
        }),
      );
    render(
      <AppContextProvider>
        <Harness />
      </AppContextProvider>,
    );
    const input = screen.getByLabelText('Project backup file');
    fireEvent.change(input, { target: { files: [new File(['one'], 'first.opstudio')] } });
    fireEvent.change(input, { target: { files: [new File(['two'], 'second.opstudio')] } });
    await act(async () => finishSecond(restored('Second request')));
    expect(await screen.findByText('Opened project backup second.opstudio')).toBeVisible();
    await act(async () => finishFirst(restored('First request')));
    expect(screen.getByLabelText('project name')).toHaveTextContent('Second request');
    expect(screen.queryByText('Opened project backup first.opstudio')).not.toBeInTheDocument();
  });
});
