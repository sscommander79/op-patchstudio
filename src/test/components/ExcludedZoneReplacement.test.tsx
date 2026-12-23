import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AudioImportProvider } from '../../components/common/AudioImportProvider';
import { StudioShell } from '../../components/common/StudioShell';
import { MultisampleTool } from '../../components/multisample/MultisampleTool';
import {
  AppContextProvider,
  initialState,
  useAppContext,
  useProjectHistory,
  type MultisampleFile,
} from '../../context/AppContext';
import type { SessionTake } from '../../audio/recording/captureSession';
import * as recordingApplication from '../../utils/recordingApplication';
import { applyWithoutUndo, undoAgreement, undoWarning } from '../fixtures/undoLossQuestion';
import { duplicateZone } from '../fixtures/n5aLegacyDuplicates';

interface CaptureDeps {
  onStatus: (status: { state: string }) => void;
  onTake: (take: SessionTake) => void | Promise<void>;
}
const mocked = vi.hoisted(() => ({ prepare: vi.fn(), takes: 0 }));
vi.mock('../../utils/audioImport', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../utils/audioImport')>()),
  prepareAudioImportFiles: mocked.prepare,
}));
vi.mock('../../audio/recording/captureProcessor.ts?worker&url', () => ({ default: '/x.js' }));
vi.mock('../../audio/recording/captureSession', () => ({
  RECORDING_LIMITS: { takes: 32, ownedBytes: 256 * 1024 * 1024, flushMs: 500 },
  CaptureSession: class {
    status = { state: 'idle' };
    deps: CaptureDeps;
    constructor(deps: CaptureDeps) {
      this.deps = deps;
    }
    async enableInput() {
      this.status = { state: 'monitoring' };
      this.deps.onStatus(this.status);
      return true;
    }
    async enumerateInputs() {
      return [{ deviceId: 'synthetic', label: 'Synthetic input' }];
    }
    start() {
      const audioBuffer = new AudioContext().createBuffer(1, 8, 8_000);
      void this.deps.onTake({
        id: `take-${++mocked.takes}`,
        audioBuffer,
        frames: 8,
        sampleRate: 8_000,
        channels: 1,
        actualPreRollFrames: 0,
        completionReason: 'manual',
      });
    }
    async stop() {}
    async dispose() {}
  },
}));

const zone = (name: string, rootNote = 60, included = true): MultisampleFile => ({
  ...duplicateZone(name, rootNote),
  ...(included ? {} : { included }),
});
let context: ReturnType<typeof useAppContext> & ReturnType<typeof useProjectHistory>;
function Probe() {
  context = { ...useAppContext(), ...useProjectHistory() };
  return null;
}
const zones = () => context.state.multisampleFiles;
const names = () => zones().map(({ name }) => name);
const update = (index: number, updates: Partial<MultisampleFile>) =>
  act(() => context.dispatch({ type: 'UPDATE_MULTISAMPLE_FILE', payload: { index, updates } }));
/** As large as a 48 MiB file of 16-bit audio, without allocating it: more than Undo keeps. */
function large(source: MultisampleFile): MultisampleFile {
  const frames = 24 * 1024 * 1024;
  Object.defineProperty(source.audioBuffer!, 'length', { value: frames });
  Object.defineProperty(source.audioBuffer!, 'duration', { value: frames / 44_100 });
  Object.defineProperty(source.file!, 'size', { value: frames * 2 });
  return source;
}
/** An included and two excluded recordings, all on C3. The last one is the target. */
const sharedKey = () => [
  zone('kept.wav'),
  zone('spare.wav', 60, false),
  zone('old.wav', 60, false),
];
function setup(files = sharedKey()) {
  render(
    <AppContextProvider>
      <AudioImportProvider>
        <Probe />
        <MultisampleTool />
      </AudioImportProvider>
    </AppContextProvider>,
  );
  act(() =>
    context.dispatch({
      type: 'RESTORE_SESSION',
      payload: { ...initialState, drumSamples: [], multisampleFiles: files },
    }),
  );
  return userEvent.setup();
}
type User = ReturnType<typeof userEvent.setup>;
const select = (name: string) =>
  fireEvent.change(screen.getByRole('combobox', { name: 'Selected multisample zone' }), {
    target: { value: String(names().indexOf(name)) },
  });
const newFile = () => new File(['audio'], 'new.wav');
const importDialog = () => screen.findByRole('dialog', { name: 'Import audio' });
const recorder = () => screen.findByRole('dialog', { name: 'Record takes' });
const add = (label: string) => screen.getByRole('button', { name: label });
const IMPORT = 'Add selected sounds',
  RECORD = 'Add selected takes';

async function chooseFile(user: User, name = 'old.wav') {
  select(name);
  await user.click(screen.getByRole('button', { name: 'Replace sample' }));
  fireEvent.change(screen.getByLabelText('Choose replacement multisample'), {
    target: { files: [newFile()] },
  });
  await importDialog();
  await screen.findByRole('combobox', { name: 'Destination for new.wav' });
}
async function record(user: User, name = 'old.wav', takes = 1) {
  select(name);
  await user.click(screen.getByRole('button', { name: 'Record at assigned key' }));
  const dialog = within(await recorder());
  await user.click(dialog.getByRole('button', { name: 'Enable input' }));
  for (let take = 0; take < takes; take++) {
    await user.click(await dialog.findByRole('button', { name: 'Start recording' }));
    await waitFor(() =>
      expect(dialog.getAllByRole('textbox', { name: /^Name for take/ })).toHaveLength(take + 1),
    );
  }
  return dialog;
}

beforeEach(() => {
  mocked.takes = 0;
  vi.stubGlobal('scrollTo', vi.fn());
  Element.prototype.scrollTo = vi.fn();
  Object.assign(navigator.mediaDevices, {
    getUserMedia: vi.fn(),
    enumerateDevices: vi.fn(async () => []),
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
  });
  vi.stubGlobal('AudioWorkletNode', class {});
  mocked.prepare.mockImplementation(async (records: { id: string; path: string }[]) => {
    const audioBuffer = new AudioContext().createBuffer(1, 8, 8_000);
    return {
      assets: records.map(({ id, path }) => ({
        id,
        path,
        file: newFile(),
        audioBuffer,
        metadata: { format: 'wav', sampleRate: 8_000, bitDepth: 16, midiNote: 72, audioBuffer },
      })),
      rejected: [],
      excess: [],
    };
  });
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('choosing a replacement file for an excluded zone', () => {
  it('names that zone, and replaces only it', async () => {
    const user = setup(),
      before = zones();
    await chooseFile(user);
    expect(
      screen.getByText(
        'This replaces “old.wav” at C3. That zone stays excluded from device export. Other recordings on the same key are not changed.',
      ),
    ).toBeVisible();
    expect(within(await importDialog()).queryByText(/kept\.wav/)).toBeNull();
    await user.click(add(IMPORT));
    expect(names()).toEqual(['kept.wav', 'spare.wav', 'new.wav']);
    expect(zones()[2]).toMatchObject({ rootNote: 60, included: false });
    expect(zones().slice(0, 2)).toEqual(before.slice(0, 2));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    await waitFor(() =>
      expect(screen.getByRole('button', { name: 'Replace sample' })).toHaveFocus(),
    );
    act(() => context.dispatch({ type: 'UNDO' }));
    expect(names()).toEqual(['kept.wav', 'spare.wav', 'old.wav']);
    act(() => context.dispatch({ type: 'REDO' }));
    expect(names()).toEqual(['kept.wav', 'spare.wav', 'new.wav']);
  });

  it('takes the zone for which the file chooser was opened, whatever is selected later', async () => {
    const user = setup();
    select('old.wav');
    await user.click(screen.getByRole('button', { name: 'Replace sample' }));
    select('spare.wav');
    fireEvent.change(screen.getByLabelText('Choose replacement multisample'), {
      target: { files: [newFile()] },
    });
    await screen.findByText(/^This replaces “old\.wav” at C3/);
    await user.click(add(IMPORT));
    expect(names()).toEqual(['kept.wav', 'spare.wav', 'new.wav']);
  });

  it('replaces the row of the sample table on which a file is dropped', async () => {
    const user = setup();
    await user.click(screen.getByRole('button', { name: 'Table' }));
    const row = document.querySelector('[data-multisample-zone="2"]')!;
    fireEvent.drop(row, { dataTransfer: { types: ['Files'], items: [], files: [newFile()] } });
    await screen.findByText(/^This replaces “old\.wav” at C3/);
    await user.click(add(IMPORT));
    expect(names()).toEqual(['kept.wav', 'spare.wav', 'new.wav']);
    expect(zones()[2].included).toBe(false);
  });

  it('shows a changed name and key, and replaces the zone where it is now', async () => {
    const user = setup();
    await chooseFile(user);
    act(() =>
      context.dispatch({
        type: 'REORDER_MULTISAMPLE_FILES',
        payload: { fromIndex: 2, toIndex: 0 },
      }),
    );
    update(0, { rootNote: 48, note: 'C2' });
    expect(
      screen.getByText(
        'This replaces “old.wav” at C2. That zone stays excluded from device export.',
      ),
    ).toBeVisible();
    await user.click(add(IMPORT));
    expect(names().sort()).toEqual(['kept.wav', 'new.wav', 'spare.wav']);
    expect(zones().find(({ name }) => name === 'new.wav')).toMatchObject({
      rootNote: 48,
      included: false,
    });
  });

  it('says when that zone has gone, and then adds nothing', async () => {
    const user = setup();
    await chooseFile(user);
    act(() => context.dispatch({ type: 'CLEAR_MULTISAMPLE_FILE', payload: 2 }));
    expect(
      screen.getByText(
        '“old.wav” can no longer be replaced: it was removed or changed after you chose it.',
      ),
    ).toBeVisible();
    const before = zones();
    await user.click(add(IMPORT));
    expect(zones()).toBe(before);
    expect(await importDialog()).toHaveTextContent(/it was removed or changed.*Nothing was added/);
  });

  it('can add the sound as a new zone instead, on a key that is asked for', async () => {
    const user = setup();
    await chooseFile(user);
    await user.selectOptions(
      screen.getByRole('combobox', { name: 'Destination for new.wav' }),
      'Add a new zone',
    );
    expect(screen.queryByText(/^This replaces/)).toBeNull();
    await user.click(await screen.findByRole('button', { name: 'Yes, assign to C4' }));
    await user.click(add(IMPORT));
    expect(names().sort()).toEqual(['kept.wav', 'new.wav', 'old.wav', 'spare.wav']);
    expect(zones().find(({ name }) => name === 'new.wav')).toMatchObject({ rootNote: 72 });
  });

  it('still replaces by key, as before, when the zone is included', async () => {
    const user = setup();
    select('kept.wav');
    await user.click(screen.getByRole('button', { name: 'Replace sample' }));
    fireEvent.change(screen.getByLabelText('Choose replacement multisample'), {
      target: { files: [newFile()] },
    });
    await importDialog();
    expect(screen.queryByRole('combobox', { name: 'Destination for new.wav' })).toBeNull();
    expect(screen.queryByText(/^This replaces/)).toBeNull();
  });
});

describe('recording onto an excluded zone', () => {
  it('names that zone and the take, and replaces only it', async () => {
    const user = setup(),
      before = zones();
    const dialog = await record(user);
    expect(dialog.getByRole('group', { name: 'This zone already has a sound' })).toBeVisible();
    expect(
      dialog.getByText(
        'Replace puts “Take 1” in place of “old.wav” at C3. That zone stays excluded from device export. Other recordings on the same key are not changed.',
      ),
    ).toBeVisible();
    expect(dialog.queryByText(/kept\.wav/)).toBeNull();
    await user.click(dialog.getByRole('radio', { name: 'Replace' }));
    await user.click(add(RECORD));
    await waitFor(() => expect(zones()[2].name).toMatch(/^Take 1/));
    expect(zones()).toHaveLength(3);
    expect(zones()[2]).toMatchObject({ rootNote: 60, included: false });
    expect(zones().slice(0, 2)).toEqual(before.slice(0, 2));
    // It has been replaced, so there is nothing left to replace again.
    expect(dialog.queryByRole('group', { name: /already has a sound/ })).toBeNull();
    await waitFor(() => expect(dialog.getByRole('button', { name: 'Close' })).toHaveFocus());
    act(() => context.dispatch({ type: 'UNDO' }));
    expect(names()).toEqual(['kept.wav', 'spare.wav', 'old.wav']);
    act(() => context.dispatch({ type: 'REDO' }));
    expect(zones()[2].name).toMatch(/^Take 1/);
  });

  it('refuses when its key changes between the press and the change', async () => {
    const user = setup();
    const dialog = await record(user);
    await user.click(dialog.getByRole('radio', { name: 'Replace' }));
    const actual = recordingApplication.prepareRecordingApplication;
    let release = () => {};
    vi.spyOn(recordingApplication, 'prepareRecordingApplication').mockImplementation(
      async (input) => {
        const prepared = await actual(input);
        await new Promise<void>((resolve) => (release = resolve));
        return prepared;
      },
    );
    await user.click(add(RECORD));
    update(2, { rootNote: 48, note: 'C2' });
    await act(async () => release());
    expect(names()).toEqual(['kept.wav', 'spare.wav', 'old.wav']);
    expect(
      dialog.getByText(
        /The key or export setting of “old\.wav” changed before it could be replaced\. Nothing was added\./,
      ),
    ).toBeVisible();
    await waitFor(() => expect(add(RECORD)).toHaveFocus());
    // The dialog now names the new key, and a second yes is for that.
    expect(dialog.getByText(/in place of “old\.wav” at C2\./)).toBeVisible();
  });

  it('says when that zone has gone, and then adds nothing', async () => {
    const user = setup();
    const dialog = await record(user);
    await user.click(dialog.getByRole('radio', { name: 'Replace' }));
    act(() => context.dispatch({ type: 'CLEAR_MULTISAMPLE_FILE', payload: 2 }));
    expect(
      dialog.getByText(
        '“old.wav” can no longer be replaced: it was removed or changed after you chose it.',
      ),
    ).toBeVisible();
    await user.click(add(RECORD));
    expect(
      await dialog.findByText(/it was removed or changed.*Nothing was added\.$/),
    ).toBeVisible();
    expect(names()).toEqual(['kept.wav', 'spare.wav']);
  });

  describe('when Undo cannot keep the old audio', () => {
    const ask = async (user: User) => {
      const dialog = await record(user);
      await user.click(dialog.getByRole('radio', { name: 'Replace' }));
      await user.click(add(RECORD));
      await waitFor(() => expect(undoWarning()).toBeVisible());
      return dialog;
    };
    it('asks first, and a yes replaces only that zone', async () => {
      const user = setup([
        zone('kept.wav'),
        zone('spare.wav', 60, false),
        large(zone('old.wav', 60, false)),
      ]);
      await ask(user);
      expect(names()).toEqual(['kept.wav', 'spare.wav', 'old.wav']);
      expect(add(RECORD)).toBeDisabled();
      await applyWithoutUndo(user);
      await waitFor(() => expect(zones()[2].name).toMatch(/^Take 1/));
      expect(names().slice(0, 2)).toEqual(['kept.wav', 'spare.wav']);
      expect(context.canUndo).toBe(false);
      await waitFor(() => expect(document.activeElement).not.toBe(document.body));
    });
    it('goes back to the takes with nothing changed', async () => {
      const user = setup([
        zone('kept.wav'),
        zone('spare.wav', 60, false),
        large(zone('old.wav', 60, false)),
      ]);
      const dialog = await ask(user);
      await user.click(dialog.getByRole('button', { name: 'Back to takes' }));
      expect(screen.queryByText(/too large to keep in Undo/)).toBeNull();
      await waitFor(() => expect(add(RECORD)).toHaveFocus());
      expect(names()).toEqual(['kept.wav', 'spare.wav', 'old.wav']);
      await user.click(add(RECORD));
      await waitFor(() => expect(undoWarning()).toBeVisible());
      expect(undoAgreement()).not.toBeChecked();
    });
    it('adds nothing after the project changed under the question', async () => {
      const user = setup([
        zone('kept.wav'),
        zone('spare.wav', 60, false),
        large(zone('old.wav', 60, false)),
      ]);
      const dialog = await ask(user);
      update(0, { inPoint: 0.0002 });
      await applyWithoutUndo(user);
      expect(
        await dialog.findByText(/The project changed while this question was open/),
      ).toBeVisible();
      expect(names()).toEqual(['kept.wav', 'spare.wav', 'old.wav']);
    });
  });

  it('puts the first take there and adds the others', async () => {
    const user = setup();
    const dialog = await record(user, 'old.wav', 2);
    await user.click(dialog.getByRole('radio', { name: 'Replace' }));
    expect(
      dialog.getByText(
        /“Take 1” in place of “old\.wav”.*other selected takes are added as new zones\.$/,
      ),
    ).toBeVisible();
    for (const button of dialog.queryAllByRole('button', { name: /^Yes, assign to / }))
      await user.click(button);
    if (add(RECORD).matches(':disabled'))
      fireEvent.change(dialog.getByRole('spinbutton', { name: /take-2/ }), {
        target: { value: '64' },
      });
    await user.click(add(RECORD));
    await waitFor(() => expect(zones()).toHaveLength(4));
    const [first] = zones().filter(({ name }) => name.startsWith('Take 1'));
    expect(first).toMatchObject({ rootNote: 60, included: false });
    expect(zones().filter(({ included }) => included === false)).toHaveLength(2);
    expect(names()).not.toContain('old.wav');
  });
});

describe('the focus after the guided setup', () => {
  const open = async (source?: RegExp) => {
    window.history.replaceState(null, '', '#/studio/source');
    render(
      <AppContextProvider>
        <AudioImportProvider>
          <Probe />
          <StudioShell />
        </AudioImportProvider>
      </AppContextProvider>,
    );
    if (source) fireEvent.click(await screen.findByRole('button', { name: source }));
    return userEvent.setup();
  };
  const expectHeading = async (start: HTMLElement) => {
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    await waitFor(() => expect(document.activeElement?.tagName).toBe('H1'));
    // The button that opened the dialog went with the page it was on.
    expect(start.isConnected).toBe(false);
  };
  it.each(['Cancel import', IMPORT])('goes to the heading after “%s”', async (button) => {
    const user = await open();
    const start = await screen.findByRole('button', { name: 'Add audio file' });
    start.focus();
    fireEvent.change(screen.getByLabelText('Instrument audio files'), {
      target: { files: [newFile()] },
    });
    const dialog = within(await importDialog());
    await user.click(await dialog.findByRole('button', { name: /^Yes, assign to / }));
    await user.click(dialog.getByRole('button', { name: button }));
    await expectHeading(start);
  });
  it('goes to the heading after the guided recorder closes', async () => {
    const user = await open(/^A synth|hardware|Synth/);
    const start = await screen.findByRole('button', { name: 'Connect and check sound' });
    await user.click(start);
    const dialog = within(await screen.findByRole('dialog'));
    await user.click(dialog.getByRole('button', { name: 'Close' }));
    await expectHeading(start);
  });
});
