import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useLayoutEffect } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AudioImportProvider } from '../../components/common/AudioImportProvider';
import { StudioShell } from '../../components/common/StudioShell';
import { DrumTool } from '../../components/drum/DrumTool';
import { MultisampleTool } from '../../components/multisample/MultisampleTool';
import {
  AppContextProvider,
  initialState,
  useAppContext,
  useProjectHistory,
  type MultisampleFile,
} from '../../context/AppContext';
import type { SessionTake } from '../../audio/recording/captureSession';
import { audioContextManager } from '../../utils/audioContext';
import * as recordingApplication from '../../utils/recordingApplication';
import { applyWithoutUndo, undoAgreement, undoWarning } from '../fixtures/undoLossQuestion';
import { duplicateZone } from '../fixtures/n5aLegacyDuplicates';
import { connectInput } from '../connect';
import { isHeld } from '../isHeld';

interface CaptureDeps {
  onStatus: (status: { state: string }) => void;
  onTake: (take: SessionTake) => void | Promise<void>;
}
const mocked = vi.hoisted(() => ({ prepare: vi.fn(), takes: 0, starts: 0, untilStop: false }));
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
    /** Records until Stop when a test says so. Otherwise a take is complete at once. */
    start() {
      mocked.starts++;
      if (mocked.untilStop) {
        this.status = { state: 'recording' };
        this.deps.onStatus(this.status);
      } else this.seal();
    }
    arm() {
      this.start();
    }
    seal() {
      const audioBuffer = new AudioContext().createBuffer(1, 8, 8_000);
      // The takes have the same name on the same key, so each is known by its audio.
      audioBuffer.getChannelData(0).fill(++mocked.takes / 8);
      void this.deps.onTake({
        id: `take-${mocked.takes}`,
        audioBuffer,
        frames: 8,
        sampleRate: 8_000,
        channels: 1,
        actualPreRollFrames: 0,
        completionReason: 'manual',
      });
    }
    async stop() {
      if (this.status.state === 'recording') this.seal();
      this.status = { state: 'stopped' };
      this.deps.onStatus(this.status);
    }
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
  useLayoutEffect(() => {
    const press = onScreen;
    onScreen = undefined;
    press?.();
  });
  return null;
}
/** Done once when the next change of the project is on the screen, before React runs its effects. */
let onScreen: (() => void) | undefined;
const zones = () => context.state.multisampleFiles;
const names = () => zones().map(({ name }) => name);
/** Which take is in a zone, counted from 1. */
const takeIn = ({ audioBuffer }: MultisampleFile) => audioBuffer!.getChannelData(0)[0] * 8;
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
const recorder = () => screen.findByRole('dialog', { name: 'Record one sound' });
const add = (label: string | RegExp) =>
  // The editor behind the window has a button to add sounds as well.
  within(screen.getAllByRole('dialog').at(-1)!).getByRole('button', { name: label });
/** What was recorded and is still there. */
const ROW = { name: /^Recording .* of \d+$/ };
const row = (take: string) =>
  within(document.querySelector<HTMLElement>(`[data-take-row="${take}"]`)!);
const selectBox = (take: string) => row(take).getByRole('checkbox', { name: /^Select/ });
const IMPORT = /^Add (\d+ )?sounds?$/,
  RECORD = /^Add (\d+ sounds?|sounds)$/,
  /** While Replace is chosen the limit is worth knowing, but nothing has to be done about it. */
  FULL =
    'This instrument has 24 recordings and can have no more. A recording can still be replaced.';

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
  await user.click(connectInput());
  for (let take = 0; take < takes; take++) {
    await user.click(await dialog.findByRole('button', { name: 'Start recording' }));
    await waitFor(() => expect(dialog.getAllByRole('group', ROW)).toHaveLength(take + 1));
  }
  return dialog;
}

const confirmKey = (take: string, note: number) => {
  const field = row(take).getByLabelText(/^Note number of/);
  fireEvent.change(field, { target: { value: String(note) } });
  fireEvent.blur(field);
};

beforeEach(() => {
  mocked.takes = mocked.starts = 0;
  mocked.untilStop = false;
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
        'This replaces “old.wav” at C3. It stays excluded from device export. Other recordings on the same key are not changed.',
      ),
    ).toBeVisible();
    expect(within(await importDialog()).queryByText(/kept\.wav/)).toBeNull();
    await user.click(add(IMPORT));
    expect(names()).toEqual(['kept.wav', 'spare.wav', 'new.wav']);
    expect(zones()[2]).toMatchObject({ rootNote: 60, included: false });
    expect(zones().slice(0, 2)).toEqual(before.slice(0, 2));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    await waitFor(() =>
      expect(screen.getByRole('heading', { name: 'Edit your recordings' })).toHaveFocus(),
    );
    act(() => context.dispatch({ type: 'UNDO' }));
    expect(names()).toEqual(['kept.wav', 'spare.wav', 'old.wav']);
    act(() => context.dispatch({ type: 'REDO' }));
    expect(names()).toEqual(['kept.wav', 'spare.wav', 'new.wav']);
  });

  it('counts the memory that is in use without the zone that is replaced', async () => {
    const user = setup();
    await chooseFile(user);
    const bytes = (zone: MultisampleFile) => 24 + 4 * zone.audioBuffer!.length,
      budget = () => mocked.prepare.mock.calls.at(-1)![7] as { existingDecodedBytes: number };
    expect(bytes(zones()[2])).toBeGreaterThan(24);
    expect(budget().existingDecodedBytes).toBe(bytes(zones()[0]) + bytes(zones()[1]));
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
      screen.getByText('This replaces “old.wav” at C2. It stays excluded from device export.'),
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
      'Add it as a new recording',
    );
    expect(screen.queryByText(/^This replaces/)).toBeNull();
    await user.click(await screen.findByRole('button', { name: 'Yes, assign to C4' }));
    await user.click(add(IMPORT));
    expect(names().sort()).toEqual(['kept.wav', 'new.wav', 'old.wav', 'spare.wav']);
    expect(zones().find(({ name }) => name === 'new.wav')).toMatchObject({ rootNote: 72 });
  });

  it('names the recording that is replaced instead, on the key that is chosen', async () => {
    const user = setup([zone('kept.wav', 48), zone('old.wav', 60, false)]);
    await chooseFile(user);
    const destination = screen.getByRole('combobox', { name: 'Destination for new.wav' });
    await user.selectOptions(destination, 'Add it as a new recording');
    await user.click(await screen.findByRole('button', { name: 'No, choose another key' }));
    await user.selectOptions(
      screen.getByRole('combobox', { name: 'Assign key for new.wav' }),
      '48',
    );
    const assignment = screen.getByRole('combobox', { name: 'Assignment for new.wav' });
    expect(destination).toHaveDisplayValue('Add it as a new recording');
    await user.selectOptions(assignment, 'replace');
    expect(destination).toHaveDisplayValue('Replace “kept.wav” at C2');
    expect(screen.getByText('This replaces “kept.wav” at C2.')).toBeVisible();
    await user.selectOptions(assignment, 'unassigned');
    expect(destination).toHaveDisplayValue('Add it as a new recording');
    expect(screen.queryByText(/^This replaces/)).toBeNull();
    await user.selectOptions(assignment, 'replace');
    await user.click(add(IMPORT));
    expect(names()).toEqual(['old.wav', 'new.wav']);
  });

  describe('and another recording to replace on the key that is chosen', () => {
    /** Adds the sound at C4, in place of what is there. */
    const replaceAtC4 = async (user: User) => {
      await chooseFile(user);
      const destination = screen.getByRole('combobox', { name: 'Destination for new.wav' });
      await user.selectOptions(destination, 'Add it as a new recording');
      await user.click(await screen.findByRole('button', { name: 'Yes, assign to C4' }));
      await user.selectOptions(
        screen.getByRole('combobox', { name: 'Assignment for new.wav' }),
        'replace',
      );
      expect(screen.getByText('This replaces “kept.wav” at C4.')).toBeVisible();
      return destination;
    };
    it.each<[string, () => void]>([
      [
        'is removed',
        () => act(() => context.dispatch({ type: 'CLEAR_MULTISAMPLE_FILE', payload: 0 })),
      ],
      ['gets another key', () => update(0, { rootNote: 48, note: 'C2' })],
      ['is excluded', () => update(0, { included: false })],
      ['is no longer alone there', () => update(1, { rootNote: 72, included: true })],
    ])('promises nothing any more when that recording %s', async (_, edit) => {
      const user = setup([zone('kept.wav', 72), zone('old.wav', 60, false)]);
      const destination = await replaceAtC4(user);
      edit();
      expect(
        screen.getByText(
          'What is at C4 has changed since you chose to replace it. Choose Change to assign a key again.',
        ),
      ).toBeVisible();
      expect(screen.queryByText(/^This replaces/)).toBeNull();
      expect(destination).toHaveDisplayValue('Choose a key again');
      const before = zones();
      await user.click(add(IMPORT));
      expect(zones()).toBe(before);
      // The way out that the text names.
      await user.click(screen.getByRole('button', { name: 'Change' }));
      expect(destination).toHaveDisplayValue('Add it as a new recording');
    });
    it('names that recording as it is called now', async () => {
      const user = setup([zone('kept.wav', 72), zone('old.wav', 60, false)]);
      const destination = await replaceAtC4(user);
      update(0, { name: 'renamed.wav' });
      expect(screen.getByText('This replaces “renamed.wav” at C4.')).toBeVisible();
      expect(destination).toHaveDisplayValue('Replace “renamed.wav” at C4');
      await user.click(add(IMPORT));
      expect(names()).toEqual(['new.wav', 'old.wav']);
    });
  });

  it('asks to select the sound again, and not for a key, when it is left out', async () => {
    const user = setup();
    await chooseFile(user);
    const include = screen.getByRole('checkbox', { name: 'Include new.wav' });
    await user.click(include);
    expect(add(IMPORT)).toBeDisabled();
    expect(screen.getByText('Select a sound again to add it.')).toBeVisible();
    expect(screen.queryByText(/Assign a key to a sound/)).toBeNull();
    await user.click(include);
    expect(screen.queryByText('Select a sound again to add it.')).toBeNull();
    expect(add(IMPORT)).toBeEnabled();
    // A sound without a key is still asked for one.
    await user.selectOptions(
      screen.getByRole('combobox', { name: 'Destination for new.wav' }),
      'Add it as a new recording',
    );
    expect(screen.getByText('Assign a key to a sound before adding it.')).toBeVisible();
  });

  it('says what can be done with the other file when the first one takes the last place', async () => {
    const others = Array.from({ length: 23 }, (_, n) => zone(`${n}.wav`, n));
    const user = setup(others);
    fireEvent.change(screen.getAllByLabelText('choose multisample audio files')[0], {
      target: { files: [newFile(), newFile()] },
    });
    const dialog = within(await importDialog());
    await user.click((await dialog.findAllByRole('button', { name: 'Yes, assign to C4' }))[0]);
    // The first is left out, and the second has no key yet.
    const [first] = dialog.getAllByRole('checkbox', { name: 'Include new.wav' });
    await user.click(first);
    expect(
      dialog.getByText('Select a sound again, or assign a key to one that has none.'),
    ).toBeVisible();
    await user.click(first);
    await user.click(dialog.getAllByRole('button', { name: 'No, choose another key' })[0]);
    await user.selectOptions(
      dialog.getByRole('combobox', { name: 'Assign key for new.wav' }),
      '80',
    );
    await user.click(add(IMPORT));
    expect(zones()).toHaveLength(24);
    const notice = await dialog.findByText(/^1 added; 1 not added\./);
    expect(notice).toHaveTextContent(
      '1 added; 1 not added. Replace recordings to add them, or close this review without adding the remaining files.',
    );
    expect(
      dialog.getByText(/^This instrument has 24 recordings and can have no more\./),
    ).toBeVisible();
    act(() => context.dispatch({ type: 'CLEAR_MULTISAMPLE_FILE', payload: 23 }));
    expect(notice).toHaveTextContent(/Choose their keys to add them/);
    expect(dialog.queryByText(/^This instrument has/)).toBeNull();
    await user.click(add(IMPORT));
    expect(zones()).toHaveLength(24);
  });

  it('says before and after Apply that a full project has no room for a new zone', async () => {
    const others = Array.from({ length: 23 }, (_, n) => zone(`${n}.wav`, n));
    const user = setup([...others, zone('old.wav', 60, false)]);
    const noRoom =
      'This instrument has 24 recordings and can have no more. Replace a recording, or remove one first.';
    await chooseFile(user);
    expect(screen.queryByText(noRoom)).toBeNull();
    expect(screen.getByText(FULL)).toBeVisible();
    const destination = screen.getByRole('combobox', { name: 'Destination for new.wav' });
    await user.selectOptions(destination, 'Add it as a new recording');
    expect(screen.getByText(noRoom)).toBeVisible();
    expect(screen.queryByText(FULL)).toBeNull();
    await user.click(await screen.findByRole('button', { name: 'Yes, assign to C4' }));
    expect(screen.getByText(noRoom)).toBeVisible();
    await user.click(add(IMPORT));
    expect(within(await importDialog()).getByRole('alert')).toHaveTextContent(
      'Nothing was added, because the instrument already had 24 recordings. Replace a recording, or remove one first.',
    );
    expect(zones()).toHaveLength(24);

    // Both ways out work, and then nothing says any more that there is no room.
    await user.selectOptions(destination, 'Replace “old.wav”');
    expect(screen.queryByText(noRoom)).toBeNull();
    expect(screen.getByText(FULL)).toBeVisible();
    await user.selectOptions(destination, 'Add it as a new recording');
    act(() => context.dispatch({ type: 'CLEAR_MULTISAMPLE_FILE', payload: 0 }));
    expect(screen.queryByText(noRoom)).toBeNull();
    expect(screen.queryByText(FULL)).toBeNull();
    await user.click(await screen.findByRole('button', { name: 'Yes, assign to C4' }));
    await user.click(add(IMPORT));
    expect(names()).toContain('new.wav');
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
    expect(dialog.getByRole('group', { name: 'This recording is there already' })).toBeVisible();
    expect(
      dialog.getByText(
        'Replace puts “C3” in place of “old.wav” at C3. It stays excluded from device export. Other recordings on the same key are not changed.',
      ),
    ).toBeVisible();
    expect(dialog.queryByText(/kept\.wav/)).toBeNull();
    await user.click(dialog.getByRole('radio', { name: 'Replace' }));
    await user.click(add(RECORD));
    await waitFor(() => expect(zones()[2].name).toMatch(/^C3/));
    expect(zones()).toHaveLength(3);
    expect(zones()[2]).toMatchObject({ rootNote: 60, included: false });
    expect(zones().slice(0, 2)).toEqual(before.slice(0, 2));
    // Nothing is left to do, so the recorder has gone and the reader is at the zones.
    expect(screen.queryByRole('dialog')).toBeNull();
    await waitFor(() =>
      expect(screen.getByRole('heading', { name: 'Edit your recordings' })).toHaveFocus(),
    );
    act(() => context.dispatch({ type: 'UNDO' }));
    expect(names()).toEqual(['kept.wav', 'spare.wav', 'old.wav']);
    act(() => context.dispatch({ type: 'REDO' }));
    expect(zones()[2].name).toMatch(/^C3/);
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
    const ask = async (user: User, takes = 1) => {
      const dialog = await record(user, 'old.wav', takes);
      for (let take = 2; take <= takes; take++) await user.click(selectBox(`take-${take}`));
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
      await waitFor(() => expect(zones()[2].name).toMatch(/^C3/));
      expect(names().slice(0, 2)).toEqual(['kept.wav', 'spare.wav']);
      expect(context.canUndo).toBe(false);
      await waitFor(() => expect(document.activeElement).not.toBe(document.body));
    });
    it('takes a yes also when the project is saved right before it', async () => {
      const user = setup([zone('kept.wav'), large(zone('old.wav', 60, false))]);
      await ask(user);
      await user.click(undoAgreement());
      act(() => {
        context.dispatch({ type: 'SET_SESSION_SAVE_STATUS', payload: { status: 'saving' } });
        onScreen = () => screen.getByRole('button', { name: 'Apply without Undo' }).click();
      });
      expect(names()[1]).toMatch(/^C3/);
      await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    });
    it('leads back to the takes when the question is gone already', async () => {
      const user = setup([zone('kept.wav'), large(zone('old.wav', 60, false))]);
      await ask(user);
      const [{ operationId }] = context.state.undoQuestions!;
      act(() => context.dispatch({ type: 'WITHDRAW_UNDO_QUESTION', payload: { operationId } }));
      await applyWithoutUndo(user);
      expect(names()).toEqual(['kept.wav', 'old.wav']);
      expect(screen.queryByText(/too large to keep in Undo/)).toBeNull();
      expect(add(RECORD)).toBeEnabled();
    });
    it('goes back to the takes with nothing changed', async () => {
      const user = setup([
        zone('kept.wav'),
        zone('spare.wav', 60, false),
        large(zone('old.wav', 60, false)),
      ]);
      const dialog = await ask(user);
      await user.click(dialog.getByRole('button', { name: 'Back to the recordings' }));
      expect(screen.queryByText(/too large to keep in Undo/)).toBeNull();
      await waitFor(() => expect(add(RECORD)).toHaveFocus());
      expect(names()).toEqual(['kept.wav', 'spare.wav', 'old.wav']);
      await user.click(add(RECORD));
      await waitFor(() => expect(undoWarning()).toBeVisible());
      expect(undoAgreement()).not.toBeChecked();
    });
    it('records nothing while it is open', async () => {
      const user = setup([
        zone('kept.wav'),
        zone('spare.wav', 60, false),
        large(zone('old.wav', 60, false)),
      ]);
      const dialog = await ask(user);
      const starts = mocked.starts;
      const press = dialog.getByRole('button', { name: 'Start recording' });
      await user.click(press);
      expect(press).toHaveFocus();
      expect(mocked.starts).toBe(starts);
      expect(dialog.getAllByRole('group', ROW)).toHaveLength(1);
      expect(dialog.getByText(/^Replace puts “C3”/)).not.toHaveTextContent(/other/);
      expect(undoWarning()).toBeVisible();
    });
    it('lets go of the replaced audio once the recorder is closed', async () => {
      const old = large(zone('old.wav', 60, false));
      const user = setup([zone('kept.wav'), zone('spare.wav', 60, false), old]);
      // The second recording is not added, so the recorder stays open.
      const dialog = await ask(user, 2);
      await applyWithoutUndo(user);
      await waitFor(() => expect(zones()[2].name).toMatch(/^C3/));
      // Undo has let go of it, so only the open recorder still knows what it was opened for.
      expect(context.canUndo).toBe(false);
      expect(isHeld(old.audioBuffer)).toBe(true);
      // It has been replaced, so there is nothing left to replace again.
      expect(dialog.queryByRole('group', { name: /is there already/ })).toBeNull();
      await user.click(dialog.getByRole('button', { name: 'Leave' }));
      await user.click(dialog.getByRole('button', { name: 'Stop and discard' }));
      expect(isHeld(zones()[2].audioBuffer)).toBe(true);
      expect(isHeld(old.audioBuffer)).toBe(false);
      expect(isHeld(old.file)).toBe(false);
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

  /** Two takes on the target, of which the second is confirmed at E3. */
  const twoTakes = async (user: User) => {
    const dialog = await record(user, 'old.wav', 2);
    confirmKey('take-2', 64);
    return dialog;
  };
  const replacement = (dialog: Awaited<ReturnType<typeof record>>) =>
    dialog.getByRole<HTMLInputElement>('radio', { name: 'Replace' });
  /** Holds the preparation of the takes until it is released. */
  const holdPreparation = () => {
    const actual = recordingApplication.prepareRecordingApplication;
    const gate = { release: () => {} };
    vi.spyOn(recordingApplication, 'prepareRecordingApplication').mockImplementation(
      async (input) => {
        const prepared = await actual(input);
        await new Promise<void>((resolve) => (gate.release = resolve));
        return prepared;
      },
    );
    return gate;
  };

  it('puts the first take there and adds the others', async () => {
    const user = setup();
    const dialog = await record(user, 'old.wav', 2);
    await user.click(dialog.getByRole('radio', { name: 'Replace' }));
    expect(
      dialog.getByText(/“C3” in place of “old\.wav”.*The other recording gets a key of its own\.$/),
    ).toBeVisible();
    confirmKey('take-2', 64);
    await user.click(add(RECORD));
    await waitFor(() => expect(zones()).toHaveLength(4));
    const [first] = zones().filter(({ name }) => name.startsWith('C3'));
    expect(first).toMatchObject({ rootNote: 60, included: false });
    expect(zones().filter(({ included }) => included === false)).toHaveLength(2);
    expect(names()).not.toContain('old.wav');
  });

  it.each([1, 2])('says what becomes of the other takes with %i free places', async (free) => {
    const others = Array.from({ length: 23 - free }, (_, n) => zone(`${n}.wav`, n));
    const user = setup([...others, zone('old.wav', 60, false)]);
    const dialog = await record(user, 'old.wav', 4);
    confirmKey('take-2', 70);
    confirmKey('take-3', 71);
    confirmKey('take-4', 72);
    expect(dialog.getByText(/^Replace puts/)).toHaveTextContent(
      free === 1
        ? /Of the 3 other recordings, 1 recording is added and 2 stay here, because the instrument is full then\.$/
        : /Of the 3 other recordings, 2 recordings are added and 1 stays here, because the instrument is full then\.$/,
    );
    await user.click(replacement(dialog));
    await user.click(add(RECORD));
    await waitFor(() => expect(zones()).toHaveLength(24));
    expect(dialog.getAllByRole('group', ROW)).toHaveLength(3 - free);
    expect(names()).not.toContain('old.wav');
  });

  it('says that the other take stays in review when all 24 zones are used', async () => {
    const others = Array.from({ length: 23 }, (_, n) => zone(`${n}.wav`, n));
    const user = setup([...others, zone('old.wav', 60, false)]);
    const dialog = await twoTakes(user);
    expect(dialog.getByText(/^Replace puts/)).toHaveTextContent(
      /The other recording stays here, because the instrument is full\.$/,
    );
    await user.click(replacement(dialog));
    await user.click(add(RECORD));
    await waitFor(() => expect(names()).not.toContain('old.wav'));
    expect(zones()).toHaveLength(24);
    expect(dialog.getByRole('group', ROW)).toHaveAccessibleName('Recording E3, 1 of 1');
  });

  describe.each([0, 1])('with %i free places', (free) => {
    const others = () => Array.from({ length: 23 - free }, (_, n) => zone(`${n}.wav`, n));
    it.each<[string, number[]]>([
      ['an occupied key', [5]],
      ['the same key', [90, 90]],
    ])('replaces, and keeps takes in review that have %s', async (_, keys) => {
      const user = setup([...others(), zone('old.wav', 60, false)]);
      const dialog = await record(user, 'old.wav', 1 + free + keys.length);
      if (free) confirmKey('take-2', 70);
      keys.forEach((key, index) => confirmKey(`take-${2 + free + index}`, key));
      expect(dialog.getByText(/^Replace puts/)).toHaveTextContent(/stays? here/);
      await user.click(replacement(dialog));
      await user.click(add(RECORD));
      await waitFor(() => expect(names()).not.toContain('old.wav'));
      expect(zones()).toHaveLength(24);
      expect(dialog.queryByRole('alert')).toBeNull();
      expect(dialog.getAllByRole('group', ROW)).toHaveLength(keys.length);
    });

    it('needs no key for a take that stays in review, and never adds it without one', async () => {
      const user = setup([...others(), zone('old.wav', 60, false)]);
      const dialog = await record(user, 'old.wav', 2 + free);
      if (free) {
        await user.click(replacement(dialog));
        expect(add(RECORD)).toBeDisabled();
        confirmKey('take-2', 70);
      }
      expect(replacement(dialog).checked).toBe(!!free);
      await user.click(replacement(dialog));
      expect(add(RECORD)).toBeEnabled();
      // A place becomes free after the press, before the takes are prepared.
      const actual = recordingApplication.prepareRecordingApplication;
      vi.spyOn(recordingApplication, 'prepareRecordingApplication').mockImplementation((input) =>
        actual({
          ...input,
          state: { ...input.state, multisampleFiles: input.state.multisampleFiles.slice(1) },
        }),
      );
      await user.click(add(RECORD));
      await waitFor(() => expect(names()).not.toContain('old.wav'));
      expect(zones()).toHaveLength(24);
      expect(dialog.getByRole('group', ROW)).toHaveAccessibleName(
        `Recording Recording ${2 + free}, 1 of 1`,
      );
      // The place is free now for a take whose key is confirmed, and only then.
      act(() => context.dispatch({ type: 'CLEAR_MULTISAMPLE_FILE', payload: 0 }));
      expect(add(RECORD)).toBeDisabled();
      confirmKey(`take-${2 + free}`, 100);
      expect(add(RECORD)).toBeEnabled();
    });
  });

  describe('what becomes of two takes', () => {
    const NOTICE =
      'This instrument has 24 recordings and can have no more. Replace a recording, or remove one first.';
    it.each([
      [0, /The other recording stays here, because the instrument is full\.$/, NOTICE, 0],
      [
        1,
        /The other recording gets a key of its own\.$/,
        'Of the 2 ticked recordings, 1 recording is added and 1 stays here, because the instrument is full then.',
        1,
      ],
      [
        2,
        /The other recording gets a key of its own\.$/,
        'The 2 ticked recordings get keys of their own.',
        2,
      ],
    ] as const)(
      'is told for the choice that is made, with %i free places',
      async (free, replacing, adding, added) => {
        const others = Array.from({ length: 23 - free }, (_, n) => zone(`${n}.wav`, n));
        const user = setup([...others, zone('old.wav', 60, false)]);
        const dialog = await twoTakes(user);
        const freeNote = () => dialog.getByRole('radio', { name: 'Choose free key' });
        for (let round = 0; round < 2; round++) {
          await user.click(replacement(dialog));
          expect(dialog.getByText(/^Replace puts “C3” in place of/)).toHaveTextContent(replacing);
          expect(dialog.queryByText(adding)).toBeNull();
          expect(dialog.queryAllByText(FULL)).toHaveLength(free ? 0 : 1);
          expect(add(RECORD)).toBeEnabled();
          await user.click(freeNote());
          confirmKey('take-1', 90);
          expect(dialog.getByText(adding)).toBeVisible();
          expect(dialog.queryByText(FULL)).toBeNull();
          expect(dialog.getByText(/“old\.wav” at C3 is not replaced\./)).toBeVisible();
          expect(dialog.queryByText(/^Replace puts/)).toBeNull();
          expect(add(RECORD).hasAttribute('disabled')).toBe(!added);
        }
        if (!added) return;
        await user.click(add(RECORD));
        await waitFor(() => expect(zones()).toHaveLength(24 - free + added));
        expect(names()).toContain('old.wav');
        expect(screen.queryAllByRole('group', ROW)).toHaveLength(2 - added);
      },
    );

    it('is told for the take that is left after a replacement in a full instrument', async () => {
      const others = Array.from({ length: 23 }, (_, n) => zone(`${n}.wav`, n));
      const user = setup([...others, zone('old.wav', 60, false)]);
      const dialog = await record(user, 'old.wav', 2);
      await user.click(replacement(dialog));
      expect(dialog.queryByText(NOTICE)).toBeNull();
      await user.click(add(RECORD));
      await waitFor(() => expect(names()).not.toContain('old.wav'));
      // Not for its key, which it does not have either, but because there is no place for it.
      expect(await dialog.findByText(NOTICE)).toBeVisible();
      expect(add(RECORD)).toBeDisabled();
      confirmKey('take-2', 100);
      expect(add(RECORD)).toBeDisabled();
      act(() => context.dispatch({ type: 'CLEAR_MULTISAMPLE_FILE', payload: 0 }));
      expect(dialog.queryByText(NOTICE)).toBeNull();
      await user.click(add(RECORD));
      await waitFor(() => expect(zones()).toHaveLength(24));
      expect(screen.queryByRole('dialog')).toBeNull();
    });

    it('is told for an included zone, when not all takes can be added', async () => {
      const others = Array.from({ length: 23 }, (_, n) => zone(`${n}.wav`, n));
      const user = setup([...others, zone('kept.wav')]);
      const dialog = await record(user, 'kept.wav', 2);
      await user.click(replacement(dialog));
      const stays = 'The other recording stays here, because the instrument is full.';
      expect(dialog.getByText(stays)).toBeVisible();
      expect(dialog.getByText(FULL)).toBeVisible();
      await user.click(dialog.getByRole('radio', { name: 'Choose free key' }));
      expect(dialog.queryByText(stays)).toBeNull();
      expect(dialog.getByText(NOTICE)).toBeVisible();
      expect(add(RECORD)).toBeDisabled();
    });
  });

  it('selects the new sound, and nothing else after Undo, when a second take sorts the zones', async () => {
    const user = setup();
    const dialog = await twoTakes(user);
    await user.click(replacement(dialog));
    await user.click(add(RECORD));
    await waitFor(() => expect(names()[0]).toMatch(/^E3/));
    await user.click(dialog.getByRole('button', { name: 'Close' }));
    const shown = () =>
      names()[
        Number(
          screen.getByRole<HTMLSelectElement>('combobox', { name: 'Selected multisample zone' })
            .value,
        )
      ];
    expect(shown()).toMatch(/^C3/);
    act(() => context.dispatch({ type: 'UNDO' }));
    expect(shown()).toBe('old.wav');
    act(() => context.dispatch({ type: 'REDO' }));
    expect(shown()).toMatch(/^C3/);
  });

  it('keeps a finished take for which there is no key, also when it ends with Apply', async () => {
    const keys = Array.from({ length: 128 }, (_, n) => n).filter((n) => n !== 60);
    const user = setup([
      ...keys.map((n) => zone(`${n}.wav`, n, false)),
      zone('old.wav', 60, false),
    ]);
    const dialog = await record(user);
    await user.click(replacement(dialog));
    await user.click(dialog.getByRole('button', { name: 'Start recording' }));
    mocked.untilStop = true;
    await user.click(dialog.getByRole('button', { name: 'Start recording' }));
    await user.click(add(RECORD));
    await waitFor(() => expect(names()).not.toContain('old.wav'));
    for (const take of ['take-2', 'take-3']) {
      expect(selectBox(take)).not.toBeChecked();
    }
    expect(dialog.queryByText(/^on [A-G]/)).toBeNull();
    // It is an ordinary take from here: it can get a key and be selected.
    confirmKey('take-2', 100);
    expect(dialog.getByText(/^on [A-G]/)).toBeVisible();
  });

  describe('the choice to replace', () => {
    const dropped = /changed since you chose Replace\. Choose again\.$/;
    it('is dropped, and says so, when another take would now go into the zone', async () => {
      const user = setup();
      const dialog = await twoTakes(user);
      await user.click(replacement(dialog));
      expect(replacement(dialog)).toBeChecked();
      expect(dialog.queryByText(dropped)).toBeNull();
      await user.click(selectBox('take-1'));
      expect(replacement(dialog)).not.toBeChecked();
      expect(dialog.getByText(dropped)).toBeVisible();
      expect(dialog.getByText('on E3')).toBeVisible();
      await user.click(add(RECORD));
      expect(names()).toEqual(['kept.wav', 'spare.wav', 'old.wav']);

      // Chosen again it is for this take, which then shows the key that it gets.
      await user.click(replacement(dialog));
      expect(dialog.queryByText(dropped)).toBeNull();
      expect(dialog.queryByText('on E3')).toBeNull();
      await user.click(add(RECORD));
      await waitFor(() => expect(zones()[2].name).toMatch(/^C3/));
      expect(zones()[2]).toMatchObject({ rootNote: 60, included: false });
      expect(takeIn(zones()[2])).toBe(2);
      expect(row('take-1').getByRole('checkbox', { name: /^Select/ })).not.toBeChecked();
    });
    it('ends the search for another key, because the take gets that of the zone', async () => {
      const user = setup();
      const dialog = await record(user);
      expect(dialog.getByText('on C3')).toBeVisible();
      await user.click(row('take-1').getByRole('button', { name: 'Change C3, 1 of 1' }));
      await user.click(row('take-1').getByRole('button', { name: 'Change' }));
      expect(row('take-1').getByLabelText(/^Assign key for/)).toBeVisible();
      expect(add(RECORD)).toBeDisabled();
      await user.click(replacement(dialog));
      expect(row('take-1').queryByLabelText(/^Assign key for/)).toBeNull();
      expect(dialog.getByText('on C3')).toBeVisible();
      await user.click(add(RECORD));
      await waitFor(() => expect(zones()[2].name).toMatch(/^C3/));
      expect(takeIn(zones()[2])).toBe(1);
    });
    it('is dropped when that take is removed or given another key', async () => {
      const user = setup();
      const dialog = await twoTakes(user);
      await user.click(replacement(dialog));
      confirmKey('take-1', 65);
      expect(replacement(dialog)).not.toBeChecked();
      expect(dialog.getByText(dropped)).toBeVisible();
      await user.click(replacement(dialog));
      await user.click(row('take-1').getByRole('button', { name: /^Remove/ }));
      expect(replacement(dialog)).not.toBeChecked();
      expect(dialog.getByText(dropped)).toBeVisible();
    });
    it('is dropped when the zone gets another key, which the take does not show', async () => {
      const user = setup();
      const dialog = await record(user);
      await user.click(replacement(dialog));
      update(2, { rootNote: 48, note: 'C2' });
      expect(replacement(dialog)).not.toBeChecked();
      expect(dialog.getByText(dropped)).toBeVisible();
    });
    it('is dropped when the zone gets another key before the first take', async () => {
      const user = setup();
      const dialog = await record(user, 'old.wav', 0);
      await user.click(replacement(dialog));
      update(2, { rootNote: 48, note: 'C2' });
      expect(replacement(dialog)).not.toBeChecked();
      expect(dialog.getByText(dropped)).toBeVisible();
      await user.click(dialog.getByRole('button', { name: 'Start recording' }));
      await dialog.findByRole('group', ROW);
      expect(replacement(dialog)).not.toBeChecked();
      await user.click(add(RECORD));
      expect(names()).toEqual(['kept.wav', 'spare.wav', 'old.wav']);
      // Chosen again, it is for the key that the zone has now.
      await user.click(replacement(dialog));
      expect(dialog.queryByText(dropped)).toBeNull();
      await user.click(add(RECORD));
      await waitFor(() => expect(names()).not.toContain('old.wav'));
      expect(zones().find(({ name }) => name.startsWith('C2'))).toMatchObject({
        rootNote: 48,
        included: false,
      });
    });
    it('stays for a change to another take, and may be made before the first one', async () => {
      const user = setup();
      const dialog = await record(user, 'old.wav', 0);
      await user.click(replacement(dialog));
      await user.click(dialog.getByRole('button', { name: 'Start recording' }));
      await user.click(dialog.getByRole('button', { name: 'Start recording' }));
      await waitFor(() => expect(dialog.getAllByRole('group', ROW)).toHaveLength(2));
      confirmKey('take-2', 64);
      expect(replacement(dialog)).toBeChecked();
      expect(dialog.queryByText(dropped)).toBeNull();
    });
    it.each(['old.wav', 'kept.wav'])(
      'may be for a free note instead, before the first take is there (%s)',
      async (name) => {
        const user = setup();
        const dialog = await record(user, name, 0);
        await user.click(dialog.getByRole('radio', { name: 'Choose free key' }));
        await user.click(dialog.getByRole('button', { name: 'Start recording' }));
        await dialog.findByRole('group', ROW);
        // The key is only proposed, so it is still asked for.
        expect(dialog.queryByText(/^on [A-G]/)).toBeNull();
        expect(add(RECORD)).toBeDisabled();
        confirmKey('take-1', 64);
        await user.click(add(RECORD));
        await waitFor(() => expect(zones()).toHaveLength(4));
        expect(names()).toEqual(expect.arrayContaining(['kept.wav', 'spare.wav', 'old.wav']));
        expect(zones().find((item) => item.name.startsWith('E3'))?.rootNote).toBe(64);
      },
    );
    it.each(['Replace', 'Keep it'])(
      'is dropped when the included zone leaves the key, so that Add works again (%s)',
      async (choice) => {
        const user = setup();
        const dialog = await record(user, 'kept.wav');
        await user.click(dialog.getByRole('radio', { name: choice }));
        update(0, { rootNote: 48, note: 'C2' });
        // The automatic recording in the same dialog has radios of its own.
        expect(
          dialog.queryByRole('radio', { name: /^(Replace|Keep it|Choose free key)$/ }),
        ).toBeNull();
        const notice = dialog.queryByText(
          'The recording that you chose to replace is no longer on that key, so nothing is replaced.',
        );
        if (choice === 'Replace') expect(notice).toBeVisible();
        else expect(notice).toBeNull();
        await user.click(add(RECORD));
        await waitFor(() => expect(zones()).toHaveLength(4));
        expect(names()).toContain('kept.wav');
        // The take is on that key now, and nothing was chosen for it.
        expect(screen.queryByText(/chose to replace|chose Replace/)).toBeNull();
        expect(zones().find(({ name }) => name.startsWith('C3'))).toMatchObject({
          rootNote: 60,
        });
      },
    );
    it('is dropped for an included zone as well', async () => {
      const user = setup();
      const dialog = await record(user, 'kept.wav', 2);
      confirmKey('take-2', 64);
      await user.click(replacement(dialog));
      await user.click(selectBox('take-1'));
      expect(replacement(dialog)).not.toBeChecked();
      expect(dialog.getByText(dropped)).toBeVisible();
      await user.click(add(RECORD));
      expect(names()).toEqual(['kept.wav', 'spare.wav', 'old.wav']);
    });
  });

  it.each(['old.wav', 'kept.wav'])(
    'adds only what was reviewed when another take is still recording (%s)',
    async (name) => {
      const user = setup();
      const dialog = await record(user, name);
      await user.click(replacement(dialog));
      mocked.untilStop = true;
      await user.click(dialog.getByRole('button', { name: 'Start recording' }));
      await user.click(add(RECORD));
      await waitFor(() => expect(names()).not.toContain(name));
      expect(zones()).toHaveLength(3);
      expect(
        dialog.getByText(
          '“Recording 2” was still being recorded when you added the others. It was not added and stays here.',
        ),
      ).toBeVisible();
      expect(dialog.getByRole('group', ROW)).toHaveAccessibleName('Recording Recording 2, 1 of 1');
      expect(selectBox('take-2')).not.toBeChecked();
      await user.click(row('take-2').getByRole('button', { name: /^Remove/ }));
      expect(dialog.queryByText(/was still being recorded/)).toBeNull();
    },
  );

  it('adds only the reviewed drum sound when another one is still recording', async () => {
    render(
      <AppContextProvider>
        <Probe />
        <DrumTool recorderRequest={{ id: 1, tab: 'drum', start: 'one' }} />
      </AppContextProvider>,
    );
    const user = userEvent.setup();
    const dialog = within(await recorder());
    await user.click(connectInput());
    await user.click(dialog.getByRole('button', { name: 'Start recording' }));
    await dialog.findByRole('group', ROW);
    mocked.untilStop = true;
    await user.click(dialog.getByRole('button', { name: 'Start recording' }));
    await user.click(add(RECORD));
    await dialog.findByText(/^“Recording 2” was still being recorded/);
    const loaded = () => context.state.drumSamples.filter(({ isLoaded }) => isLoaded);
    await waitFor(() => expect(loaded().map(({ name }) => name)).toEqual(['Kick.opfloat']));
    expect(dialog.getByRole('group', ROW)).toHaveAccessibleName('Recording Recording 2, 1 of 1');
  });

  it('records nothing while the takes are being prepared, and keeps the focus', async () => {
    const user = setup();
    const dialog = await record(user, 'old.wav', 2);
    await user.click(selectBox('take-2'));
    await user.click(replacement(dialog));
    const gate = holdPreparation(),
      starts = mocked.starts;
    await user.click(add(RECORD));
    expect(add('Adding the sounds…')).toBeDisabled();
    for (const press of [dialog.getByRole('button', { name: 'Start recording' }), connectInput()]) {
      await user.click(press);
      expect(press).toHaveFocus();
      expect(press).toHaveAttribute('aria-disabled', 'true');
    }
    await user.selectOptions(
      dialog.getByRole('combobox', { name: 'Recording starts' }),
      'When sound is heard',
    );
    const wait = dialog.getByRole('button', { name: 'Wait for sound' });
    await user.click(wait);
    expect(wait).toHaveFocus();
    expect(mocked.starts).toBe(starts);
    await act(async () => gate.release());
    await waitFor(() => expect(names()).not.toContain('old.wav'));
    // The one that was not selected is left, so that the recorder has stayed.
    expect(dialog.getAllByRole('group', ROW)).toHaveLength(1);
    expect(wait).not.toHaveAttribute('aria-disabled');
  });

  it('does not start a recording that was asked for just before the takes were added', async () => {
    const user = setup();
    const dialog = await record(user);
    await user.click(replacement(dialog));
    let release = () => {};
    const createContext = audioContextManager.createContext.bind(audioContextManager);
    vi.spyOn(audioContextManager, 'createContext').mockImplementation((options) =>
      Object.assign(createContext(options), {
        createBufferSource: () => ({ connect() {}, start() {}, stop() {}, disconnect() {} }),
        close: () => new Promise<void>((resolve) => (release = resolve)),
      }),
    );
    await user.click(row('take-1').getByRole('button', { name: /^Listen to/ }));
    const gate = holdPreparation(),
      starts = mocked.starts;
    await waitFor(() => expect(row('take-1').getByRole('button', { name: /^Stop/ })).toBeEnabled());
    // It first waits for the preview to end.
    await user.click(dialog.getByRole('button', { name: 'Start recording' }));
    await user.click(add(RECORD));
    await act(async () => release());
    expect(mocked.starts).toBe(starts);
    await act(async () => gate.release());
    await waitFor(() => expect(names()).not.toContain('old.wav'));
    expect(mocked.starts).toBe(starts);
  });
});

describe('the focus after the first step', () => {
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
  it('goes to the heading after an import that replaces a recording', async () => {
    const user = await open();
    act(() =>
      context.dispatch({
        type: 'RESTORE_SESSION',
        payload: {
          ...initialState,
          drumSamples: [],
          multisampleFiles: [zone('kept.wav', 48), zone('there.wav', 72)],
        },
      }),
    );
    const start = await screen.findByRole('button', { name: 'Add audio file' });
    start.focus();
    fireEvent.change(screen.getByLabelText('Instrument audio files'), {
      target: { files: [newFile()] },
    });
    const dialog = within(await importDialog());
    await user.click(await dialog.findByRole('button', { name: 'Yes, assign to C4' }));
    await user.selectOptions(
      dialog.getByRole('combobox', { name: 'Assignment for new.wav' }),
      'replace',
    );
    await user.click(dialog.getByRole('button', { name: IMPORT }));
    await expectHeading(start, true);
    expect(names().sort()).toEqual(['kept.wav', 'new.wav']);
  });
  /** That of the page, or that of the editor once everything was added. */
  const expectHeading = async (start: HTMLElement, added = false) => {
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    await waitFor(() =>
      added
        ? expect(screen.getByRole('heading', { name: 'Edit your recordings' })).toHaveFocus()
        : expect(document.activeElement?.tagName).toBe('H1'),
    );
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
    await expectHeading(start, button === IMPORT);
  });
  it('goes to the heading after the recorder closes', async () => {
    const user = await open(/^A synth|hardware|Synth/);
    const start = await screen.findByRole('button', { name: 'Connect and check sound' });
    await user.click(start);
    const dialog = within(await screen.findByRole('dialog'));
    await user.click(dialog.getByRole('button', { name: 'Close' }));
    await expectHeading(start);
  });
});

describe('Help above the recorder', () => {
  it.each([false, true])(
    'keeps the focus when the takes are added (question: %s)',
    async (asks) => {
      window.history.replaceState(null, '', '#/studio/source');
      render(
        <AppContextProvider>
          <AudioImportProvider>
            <Probe />
            <StudioShell />
          </AudioImportProvider>
        </AppContextProvider>,
      );
      const user = userEvent.setup();
      const old = zone('old.wav', 60, false);
      act(() =>
        context.dispatch({
          type: 'RESTORE_SESSION',
          payload: {
            ...initialState,
            drumSamples: [],
            multisampleFiles: [zone('kept.wav'), asks ? large(old) : old],
          },
        }),
      );
      act(
        () =>
          void window.dispatchEvent(
            new CustomEvent('opstudio-open-workspace', { detail: 'multisample' }),
          ),
      );
      await screen.findByRole('combobox', { name: 'Selected multisample zone' });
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
      const open = dialog.getByRole('button', { name: 'Recording help' });
      await user.click(open);
      const help = await screen.findByRole('dialog', { name: 'Help' });
      await waitFor(() => expect(help).toContainElement(document.activeElement as HTMLElement));
      const focused = document.activeElement;
      await act(async () => release());
      if (asks) await waitFor(() => expect(undoWarning()).toBeInTheDocument());
      else await waitFor(() => expect(names()).not.toContain('old.wav'));
      expect(focused).toHaveFocus();
      await user.keyboard('{Escape}');
      await waitFor(() => expect(open).toHaveFocus());
    },
  );
});
