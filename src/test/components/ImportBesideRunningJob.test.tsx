import { act, cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { runPcmKernel, type PcmJobs } from '../../audio/processing/kernels';
import { FitToSize } from '../../components/common/FitToSize';
import { ProcessingButton } from '../../components/common/ProcessingDialog';
import {
  AppContextProvider,
  initialState,
  useAppContext,
  type AppAction,
} from '../../context/AppContext';
import type { PreparedAudioImport } from '../../utils/audioImport';
import * as fit from '../../utils/fitToSize';

type Cleanup = PcmJobs['cleanup'];
type Instrument = 'drum' | 'multisample';
/** Every job waits until the test lets it finish. */
const jobs = vi.hoisted(() => ({ held: [] as (() => void)[] }));
vi.mock('../../audio/processing/pcmWorkerClient', () => ({
  runPcmJob: (_kind: 'cleanup', prepare: () => Cleanup['input']) =>
    new Promise<Cleanup['output']>((resolve) => {
      const input = prepare();
      jobs.held.push(() => resolve(runPcmKernel('cleanup', input)));
    }),
}));

let context: ReturnType<typeof useAppContext>;
function Probe() {
  context = useAppContext();
  return null;
}
function sound(name: string) {
  const audioBuffer = new AudioBuffer({ numberOfChannels: 1, length: 128, sampleRate: 44100 });
  audioBuffer.getChannelData(0).fill(0.5, 16, 112);
  return {
    isLoaded: true,
    name,
    file: new File(['source'], name),
    audioBuffer,
    inPoint: 0,
    outPoint: audioBuffer.duration,
    originalSampleRate: 44100,
    originalBitDepth: 16,
  };
}
const project = (): AppAction => {
  const zone = sound('zone.wav');
  return {
    type: 'RESTORE_SESSION',
    payload: {
      ...initialState,
      drumSettings: { ...initialState.drumSettings, sampleRate: 44100, normalize: false },
      multisampleSettings: {
        ...initialState.multisampleSettings,
        sampleRate: 44100,
        normalize: false,
      },
      drumSamples: [{ ...initialState.drumSamples[0], ...sound('pad.wav'), originalIndex: 0 }],
      multisampleFiles: [
        { ...zone, rootNote: 60, note: 'C4', loopStart: 0, loopEnd: zone.audioBuffer.duration },
      ] as never,
    },
  };
};
const importInto = (instrument: Instrument): AppAction => {
  const { file, audioBuffer } = sound('new.wav');
  return {
    type: 'COMMIT_PREPARED_IMPORTS',
    payload: {
      operationId: 'import',
      prepared: {
        instrument,
        expectedProjectGeneration: context.state.projectGeneration ?? 0,
        assets: [
          {
            id: 'new',
            sourceIdentity: 'new',
            path: file.name,
            file,
            audioBuffer,
            metadata: { format: 'wav', sampleRate: 44100, bitDepth: 16, midiNote: -1 },
          },
        ],
        selections: [
          {
            id: 'new',
            destination:
              instrument === 'drum'
                ? { kind: 'drum-pad', padIndex: 5, decision: 'choose-empty' }
                : { kind: 'multisample-root', rootNote: 72, decision: 'choose-free' },
          },
        ],
      } as PreparedAudioImport,
    },
  };
};
const samples = (instrument: Instrument) =>
  instrument === 'drum' ? context.state.drumSamples : context.state.multisampleFiles;
const rate = (instrument: Instrument) =>
  (instrument === 'drum' ? context.state.drumSettings : context.state.multisampleSettings)
    .sampleRate;
function setup(tool: ReactNode) {
  render(
    <AppContextProvider>
      <Probe />
      {tool}
    </AppContextProvider>,
  );
  act(() => context.dispatch(project()));
  return userEvent.setup();
}
function commitImport(instrument: Instrument) {
  act(() => context.dispatch(importInto(instrument)));
  expect(context.state.importCommitResult).toMatchObject({ status: 'committed' });
}

beforeEach(() => {
  jobs.held = [];
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe.each<[Instrument, Instrument]>([
  ['multisample', 'drum'],
  ['drum', 'multisample'],
])('work on the %s while a %s import is added', (instrument, other) => {
  it('lets a running cleanup finish and apply', async () => {
    const user = setup(<ProcessingButton instrument={instrument} focusedIndex={0} />);
    const before = samples(instrument);
    const original = before[0].audioBuffer;
    await user.click(screen.getByRole('button', { name: 'Processing' }));
    await user.click(screen.getByRole('button', { name: 'Apply cleanup' }));
    await waitFor(() => expect(jobs.held).toHaveLength(1));

    commitImport(other);
    expect(samples(instrument)).toBe(before);
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    await act(async () => jobs.held[0]());
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(samples(instrument)[0].audioBuffer).not.toBe(original);
    expect(samples(other).some((sample) => sample?.name.startsWith('new'))).toBe(true);
  });

  it('keeps a running fit and its plan current', async () => {
    const find = fit.findFitPlan;
    let release = () => {};
    const held = new Promise<void>((resolve) => (release = resolve));
    vi.spyOn(fit, 'findFitPlan').mockImplementation((state, which, unassigned) =>
      find(state, which, unassigned, {
        budget: 50,
        measure: async (candidate) => {
          await held;
          const { sampleRate } =
            which === 'drum' ? candidate.drumSettings : candidate.multisampleSettings;
          return sampleRate === 22050 ? 40 : 100;
        },
      }),
    );
    const user = setup(<FitToSize instrument={instrument} includeUnassigned={false} />);
    await user.click(screen.getByRole('button', { name: 'Find fit plan' }));
    commitImport(other);
    release();
    const apply = await screen.findByRole('button', { name: 'Apply fit plan' });
    expect(apply).toBeEnabled();
    await user.click(apply);
    expect(rate(instrument)).toBe(22050);
    expect(screen.getByRole('status', { name: 'Fit plan' })).toHaveTextContent(
      /^Fit plan applied\./,
    );
  });
});
