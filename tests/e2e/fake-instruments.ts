import type { Page } from '@playwright/test';

/** Notes without a sound. Between sounds the input of this instrument is digitally silent. */
const SILENT = [37];
/**
 * A drum machine inside the page, which answers MIDI on its own input. With `length`, all its sounds
 * are that long, in seconds.
 */
export async function installDrumMachine(page: Page, silentNotes = SILENT, sameLength?: number) {
  await page.addInitScript(
    ({ silent, length }) => {
      let play: ((note: number) => void) | undefined;
      const sent: number[] = [];
      Object.defineProperty(window, 'machineNotes', { value: sent });
      const getUserMedia = async () => {
        // At the rate of the recorder. WebKit on Linux sometimes leaves out the conversion between two
        // rates for one sound, which then comes 44,100 / 48,000 too low.
        const context = new AudioContext();
        await context.resume();
        const destination = context.createMediaStreamDestination(),
          // Keeps the input running, with nothing but zeros.
          nothing = new ConstantSourceNode(context, { offset: 0 });
        nothing.connect(destination);
        nothing.start();
        play = (note) => {
          if (silent.includes(note)) return;
          const now = context.currentTime,
            end = now + (length ?? 0.15 + (note - 36) * 0.15),
            level = new GainNode(context, { gain: 0 }),
            voice = new OscillatorNode(context, { frequency: 200 + (note - 36) * 40 });
          level.gain.setValueAtTime(0, now);
          level.gain.linearRampToValueAtTime(0.5, now + 0.005);
          level.gain.setValueAtTime(0.5, end - 0.005);
          level.gain.linearRampToValueAtTime(0, end);
          voice.connect(level).connect(destination);
          voice.start();
          voice.stop(end);
        };
        const track = destination.stream.getAudioTracks()[0],
          stop = track.stop.bind(track);
        track.stop = () => {
          stop();
          void context.close();
        };
        return destination.stream;
      };
      const events = new EventTarget();
      Object.defineProperty(navigator, 'mediaDevices', {
        configurable: true,
        value: {
          getUserMedia,
          enumerateDevices: async () => [
            { deviceId: 'machine', groupId: 'machine', kind: 'audioinput', label: 'Drum machine' },
          ],
          getSupportedConstraints: () => ({}),
          addEventListener: events.addEventListener.bind(events),
          removeEventListener: events.removeEventListener.bind(events),
        },
      });
      class Output extends EventTarget {
        id = 'machine-midi';
        name = 'Drum machine';
        manufacturer = 'Test';
        type = 'output';
        state = 'connected';
        connection = 'open';
        onstatechange = null;
        send(data: Uint8Array | number[]) {
          const [status, note, velocity] = Array.from(data);
          if ((status & 0xf0) !== 0x90 || !velocity) return;
          sent.push(note);
          play?.(note);
        }
        clear() {}
        async open() {
          return this;
        }
        async close() {
          return this;
        }
      }
      const output = new Output(),
        access = Object.assign(new EventTarget(), {
          inputs: new Map(),
          outputs: new Map([[output.id, output]]),
          sysexEnabled: false,
          onstatechange: null,
        });
      Object.defineProperty(navigator, 'requestMIDIAccess', {
        configurable: true,
        value: async () => access,
      });
    },
    { silent: silentNotes, length: sameLength },
  );
}

/** Counted from 1, as in the list. This program sounds an octave below each key. */
export const LOW = 3;
/** What a browser tells of an input. */
export interface Told {
  deviceId?: string;
  groupId?: string;
  label: string;
}
/** A synthesizer inside the page. Each program has a sound of its own, and MIDI selects it. */
export async function installSynth(page: Page) {
  // WebKit loses pieces of a stream that goes to a device at another rate, several in ten seconds on
  // GitHub, also on a page without this application, and a take with several gaps gives no clear
  // note. At the rate of the device that is rare, so only there the synthesizer runs at that rate.
  // NOT proven in WebKit: an input at another rate than the device.
  const webkit = page.context().browser()?.browserType().name() === 'webkit';
  const synth = { low: LOW, rate: webkit ? undefined : 48_000 };
  await page.addInitScript(({ low, rate }) => {
    let play: ((note: number) => void) | undefined,
      release: (() => void) | undefined,
      program = 0;
    const notes: number[][] = [],
      control = { notes, storageFull: false, inputs: [] as Told[], opened: 0 };
    Object.defineProperty(window, 'synth', { value: control });
    const add = IDBObjectStore.prototype.add;
    IDBObjectStore.prototype.add = function (...args) {
      if (control.storageFull && this.name === 'presets')
        throw new DOMException('Full', 'QuotaExceededError');
      return add.apply(this, args);
    };
    const getUserMedia = async () => {
      const context = new AudioContext(rate ? { sampleRate: rate } : undefined);
      await context.resume();
      const destination = context.createMediaStreamDestination(),
        // An input is never quite silent, and always delivers audio.
        hum = new OscillatorNode(context, { frequency: 50 }),
        humLevel = new GainNode(context, { gain: 0.0003 });
      hum.connect(humLevel).connect(destination);
      hum.start();
      play = (note) => {
        const now = context.currentTime,
          key = program === low - 1 ? note - 12 : note,
          level = new GainNode(context, { gain: 0 }),
          voice = new OscillatorNode(context, { frequency: 440 * 2 ** ((key - 69) / 12) }),
          harmonics = [0, 1, 0.5, 0.3, 0.2].map((value, index) =>
            index > 1 ? value / (1 + program) : value,
          );
        voice.setPeriodicWave(
          context.createPeriodicWave(new Float32Array(5), Float32Array.from(harmonics)),
        );
        level.gain.setValueAtTime(0, now);
        level.gain.linearRampToValueAtTime(0.25 + 0.05 * program, now + 0.01);
        voice.connect(level).connect(destination);
        voice.start();
        release = () => {
          level.gain.setTargetAtTime(0, context.currentTime, 0.03);
          voice.stop(context.currentTime + 0.4);
        };
      };
      const track = destination.stream.getAudioTracks()[0],
        stop = track.stop.bind(track),
        told = control.inputs[Math.min(control.opened, control.inputs.length - 1)];
      control.opened += 1;
      if (told) {
        const { label, ...ids } = told,
          getSettings = track.getSettings.bind(track);
        Object.defineProperty(track, 'label', { value: label });
        track.getSettings = () => ({ ...getSettings(), deviceId: '', groupId: '', ...ids });
      }
      track.stop = () => {
        stop();
        void context.close();
      };
      return destination.stream;
    };
    const events = new EventTarget();
    Object.defineProperty(navigator, 'mediaDevices', {
      configurable: true,
      value: {
        getUserMedia,
        enumerateDevices: async () => [
          { deviceId: 'synth', groupId: 'synth', kind: 'audioinput', label: 'Synth' },
        ],
        getSupportedConstraints: () => ({}),
        addEventListener: events.addEventListener.bind(events),
        removeEventListener: events.removeEventListener.bind(events),
      },
    });
    class Output extends EventTarget {
      id = 'synth-midi';
      name = 'Synth';
      manufacturer = 'Test';
      type = 'output';
      state = 'connected';
      connection = 'open';
      onstatechange = null;
      send(data: Uint8Array | number[]) {
        const [status, value, velocity] = Array.from(data);
        if ((status & 0xf0) === 0xc0) program = value;
        else if ((status & 0xf0) === 0x90 && velocity > 0) {
          notes.push([program + 1, value]);
          play?.(value);
        } else if ((status & 0xf0) === 0x80) release?.();
      }
      clear() {}
      async open() {
        return this;
      }
      async close() {
        return this;
      }
    }
    const output = new Output(),
      access = Object.assign(new EventTarget(), {
        inputs: new Map(),
        outputs: new Map([[output.id, output]]),
        sysexEnabled: false,
        onstatechange: null,
      });
    Object.defineProperty(navigator, 'requestMIDIAccess', {
      configurable: true,
      value: async () => access,
    });
  }, synth);
}
