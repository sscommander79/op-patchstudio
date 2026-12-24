import { test, expect } from './control-audit-test';
import { openLab, readExport } from './sound-preset-lab';

test('successive sounds become presets that open and export with their own audio', async ({
  context,
}) => {
  const page = await openLab(context);
  const result = await page.evaluate(async () => {
    const { save, take, opened, exported } = window.lab;
    const outcomes = [
      await save('Bass', [take(48, 0.25), take(60, 0.5)], undefined, ['Lead']),
      await save('Lead', [take(48, 0.75), take(60, 0.125)], undefined, ['Bass']),
    ];
    return { outcomes, opened: await opened(), exported: await exported() };
  });
  expect(result.outcomes).toEqual([
    { status: 'saved', name: 'Bass', presetId: expect.any(String), revision: expect.any(String) },
    { status: 'saved', name: 'Lead', presetId: expect.any(String), revision: expect.any(String) },
  ]);
  const zones = (...list: Array<[number, number]>) =>
    list.map(([root, level]) => [root, level, -level]);
  expect(result.opened).toEqual({
    Bass: zones([60, 0.5], [48, 0.25]),
    Lead: zones([60, 0.125], [48, 0.75]),
  });
  const folders = await readExport(result.exported);
  expect(Object.keys(folders).sort()).toEqual(['Bass.preset', 'Lead.preset']);
  const regions = (...list: Array<[number, number]>) =>
    list.map(([root, level]) => [root, expect.any(String), expect.closeTo(level, 1)]);
  const sorted = (folder: string) =>
    [...folders[folder]].sort((a, b) => (a as number[])[0] - (b as number[])[0]);
  expect(sorted('Bass.preset')).toEqual(regions([48, 0.25], [60, 0.5]));
  expect(sorted('Lead.preset')).toEqual(regions([48, 0.75], [60, 0.125]));
});

test('a sound of a run has its audio stored once, and it is read as its file as well', async ({
  context,
}) => {
  const page = await openLab(context);
  const result = await page.evaluate(async () => {
    const { save, take, db } = window.lab;
    await save('Bass', [take(48, 0.25)]);
    const [{ data }] = await db.getAllPresets(),
      { audioBlob, file } = data.multisampleFiles[0],
      [audio, copy] = await Promise.all(
        [audioBlob, file].map(async (item: Blob) => new Uint8Array(await item.arrayBuffer())),
      );
    // The row as it is in the database.
    const row = await new Promise<typeof data>((resolve, reject) => {
      const all = db.db.transaction('presets').objectStore('presets').getAll();
      all.onsuccess = () => resolve(all.result[0].data);
      all.onerror = () => reject(all.error);
    });
    const [zone] = row.multisampleFiles;
    return {
      file: [file instanceof File, file.name, file.type],
      sizes: [audio.length, copy.length],
      same: audio.every((byte, index) => byte === copy[index]),
      once: zone.audioBlob.bytes === zone.file.bytes,
    };
  });
  expect(result).toEqual({
    file: [true, 'MIDI 48.opfloat', 'application/vnd.op-patchstudio.float32'],
    sizes: [24 + 4410 * 8, 24 + 4410 * 8],
    same: true,
    once: true,
  });
});

test('two tabs that save the same name at once both keep their sound', async ({ context }) => {
  const pages = await Promise.all([openLab(context), openLab(context)]);
  await Promise.all(
    pages.map((page, tab) =>
      page.evaluate(
        async (level) => {
          const { save, take } = window.lab;
          for (let count = 0; count < 5; count += 1) await save('Bass', [take(48 + count, level)]);
        },
        tab ? 0.5 : 0.25,
      ),
    ),
  );
  const { opened, names } = await pages[0].evaluate(async () => ({
    opened: await window.lab.opened(),
    names: await window.lab.names(),
  }));
  const expected = ['Bass', ...Array.from({ length: 9 }, (_, index) => `Bass ${index + 2}`)].sort();
  expect(names).toEqual({ presets: expected, summaries: expected });
  // Nobody's audio was written over.
  expect(
    Object.values(opened)
      .map(([[root, level]]) => `${root} at ${level}`)
      .sort(),
  ).toEqual([0, 1, 2, 3, 4].flatMap((key) => [`${48 + key} at 0.25`, `${48 + key} at 0.5`]));
});

for (const moment of ['before', 'while preparing', 'while writing', 'while committing', 'after'])
  test(`Stop ${moment} tells what the storage really holds`, async ({ context }) => {
    const page = await openLab(context);
    const result = await page.evaluate(async (when) => {
      const { save, take, names, db } = window.lab,
        stop = new AbortController(),
        takes = [take(48, 0.25), take(60, 0.5)];
      if (when === 'before') stop.abort();
      if (when === 'while preparing') setTimeout(() => stop.abort());
      if (when === 'while writing' || when === 'while committing') {
        const add = IDBObjectStore.prototype.add;
        IDBObjectStore.prototype.add = function (...args) {
          const request = add.apply(this, args);
          if (this.name === 'presetSummaries')
            request.addEventListener('success', () => {
              if (when === 'while committing') this.transaction.commit();
              stop.abort();
            });
          return request;
        };
      }
      const outcome = await save('Bass', takes, stop.signal);
      if (when === 'after') stop.abort();
      // What a page that is opened later reads.
      await db.getPresetSummaries();
      return { status: outcome.status, names: await names() };
    }, moment);
    const kept = result.status === 'saved' ? ['Bass'] : [];
    expect(result.names).toEqual({ presets: kept, summaries: kept });
    if (moment === 'after') expect(result.status).toBe('saved');
    else if (moment === 'while committing') expect(['saved', 'stopped']).toContain(result.status);
    else expect(result.status).toBe('stopped');
  });

test('the open project keeps its recovery, its marker and its audio, however a save ends', async ({
  context,
}) => {
  const page = await openLab(context);
  const result = await page.evaluate(async () => {
    const { save, take, db, names } = window.lab;
    const url = (name: string) => `/src/utils/${name}.ts`;
    const { sessionStorageIndexedDB: session } = await import(url('sessionStorageIndexedDB'));
    const { defaultDrumSettings, defaultMultisampleSettings } = await import(
      url('defaultSettings')
    );
    const { audioBuffer } = take(72, 0.9);
    await session.saveSession({
      drumSettings: defaultDrumSettings,
      multisampleSettings: { ...defaultMultisampleSettings, presetName: 'My work' },
      drumSamples: [],
      multisampleFiles: [
        {
          file: new File([new Uint8Array([1, 2, 3])], 'mine.wav'),
          audioBuffer,
          name: 'mine.wav',
          isLoaded: true,
          rootNote: 72,
          inPoint: 0,
          outPoint: audioBuffer.duration,
          loopStart: 0,
          loopEnd: audioBuffer.duration,
        },
      ],
      selectedMultisample: 0,
      isDrumKeyboardPinned: false,
      isMultisampleKeyboardPinned: false,
      importedDrumPreset: null,
      importedMultisamplePreset: { name: 'Imported', regions: [] },
      midiNoteMapping: 'C4',
    });
    const project = async () => ({
      sessions: await db.getAllSessions(),
      samples: (await db.getAllSamples()).map(({ id, size }: { id: string; size: number }) => [
        id,
        size,
      ]),
      stored: Object.entries(localStorage),
      cookies: document.cookie,
    });
    const before = await project();
    const saved = await save('Saved', [take(48, 0.25)]);
    const stopped = await save('Stopped', [take(48, 0.25)], AbortSignal.abort());
    const add = IDBObjectStore.prototype.add;
    IDBObjectStore.prototype.add = () => {
      throw new DOMException('Injected', 'QuotaExceededError');
    };
    const failed = await save('Failed', [take(48, 0.25)]);
    IDBObjectStore.prototype.add = add;
    return {
      before,
      after: await project(),
      statuses: [saved, stopped, failed].map(({ status }) => status),
      names: await names(),
    };
  });
  expect(result.statuses).toEqual(['saved', 'stopped', 'failed']);
  expect(result.names).toEqual({ presets: ['Saved'], summaries: ['Saved'] });
  expect(result.before.sessions).toHaveLength(1);
  expect(result.before.samples).toHaveLength(1);
  expect(result.after).toEqual(result.before);
});

test('a storage that is full at the end of a save loses only that sound', async ({ context }) => {
  const page = await openLab(context);
  const result = await page.evaluate(async () => {
    const { save, take, names, opened } = window.lab,
      sound = (level: number) => [take(48, level), take(60, level)],
      outcomes = [await save('First', sound(0.25))];
    // Browsers find out when they commit: everything was written, and then all of it is undone.
    // Only the reason is made up here, because no browser lets a test make its storage small.
    const add = IDBObjectStore.prototype.add;
    IDBObjectStore.prototype.add = function (...args) {
      const request = add.apply(this, args),
        { transaction } = this;
      if (this.name === 'presetSummaries')
        request.addEventListener('success', () => {
          Object.defineProperty(transaction, 'error', {
            value: new DOMException('Full', 'QuotaExceededError'),
          });
          transaction.abort();
        });
      return request;
    };
    outcomes.push(await save('Second', sound(0.5)));
    IDBObjectStore.prototype.add = add;
    outcomes.push(await save('Third', sound(0.75)));
    return { outcomes, names: await names(), opened: await opened() };
  });
  expect(result.outcomes).toEqual([
    expect.objectContaining({ status: 'saved', name: 'First' }),
    {
      status: 'failed',
      message: expect.stringMatching(/storage of this browser is full, so “Second” was not saved/),
    },
    expect.objectContaining({ status: 'saved', name: 'Third' }),
  ]);
  expect(result.names).toEqual({ presets: ['First', 'Third'], summaries: ['First', 'Third'] });
  expect(result.opened).toEqual({
    First: [
      [60, 0.25, -0.25],
      [48, 0.25, -0.25],
    ],
    Third: [
      [60, 0.75, -0.75],
      [48, 0.75, -0.75],
    ],
  });
});

test('a tab that is closed in the middle leaves only complete presets', async ({ context }) => {
  const page = await openLab(context),
    other = await openLab(context);
  await page.evaluate(() => {
    const { save, take } = window.lab;
    void (async () => {
      for (let count = 0; count < 200; count += 1)
        await save(`Sound ${count}`, [take(48, 0.25, 200_000), take(60, 0.5, 200_000)]);
    })();
  });
  await expect
    .poll(async () => (await other.evaluate(() => window.lab.names())).presets.length)
    .toBeGreaterThan(1);
  await page.close();
  const { names, opened } = await other.evaluate(async () => ({
    names: await window.lab.names(),
    opened: await window.lab.opened(),
  }));
  expect(names.presets.length).toBeLessThan(200);
  expect(names.summaries).toEqual(names.presets);
  for (const zones of Object.values(opened))
    expect(zones).toEqual([
      [60, 0.5, -0.5],
      [48, 0.25, -0.25],
    ]);
});

for (const fullAt of [undefined, 7])
  test(`a run of twelve sounds ${fullAt ? `keeps those before the storage was full at sound ${fullAt}` : 'stores each with its own audio'}`, async ({
    context,
  }) => {
    const page = await openLab(context);
    const result = await page.evaluate(async (full) => {
      const url = '/src/audio/recording/multiSoundRun.ts',
        { startMultiSoundRun } = await import(url),
        { opened, exported, names } = window.lab;
      const add = IDBObjectStore.prototype.add;
      let presets = 0;
      IDBObjectStore.prototype.add = function (...args) {
        if (this.name === 'presets' && ++presets === full)
          throw new DOMException('Full', 'QuotaExceededError');
        return add.apply(this, args);
      };
      // An instrument of which every program and every note has its own level.
      let program = 0,
        note = 0;
      const outcome = await startMultiSoundRun({
        plan: {
          changeBy: 'program',
          loadingSeconds: 0,
          sounds: Array.from({ length: 12 }, (_, index) => ({
            name: `Sound ${index + 1}`,
            program: index + 1,
          })),
        },
        settings: {
          startNote: 48,
          endNote: 60,
          step: 12,
          velocity: 100,
          channel: 1,
          holdSeconds: 0.1,
          tailSeconds: 0,
          settleSeconds: 0,
          readinessTimeoutSeconds: 2,
        },
        audioDeviceId: 'input',
        outputId: 'output',
        midi: {
          isConnected: () => true,
          onDisconnect: () => () => undefined,
          send: ([status, value]: number[]) => {
            if (status === 0xc0) program = value + 1;
            if (status === 0x90) note = value;
          },
        },
        createCapture: (callbacks: {
          onStatus: (status: object) => void;
          onTake: (take: object) => void;
        }) => ({
          enableInput: async (_device: string, admit?: (rate: number) => boolean) =>
            admit?.(44_100) !== false,
          start: () => callbacks.onStatus({ state: 'recording', elapsedFrames: 1 }),
          stop: async () => {
            const { audioBuffer } = window.lab.take(note, program / 32 + (note === 60 ? 0.5 : 0));
            callbacks.onTake({
              id: crypto.randomUUID(),
              audioBuffer,
              frames: audioBuffer.length,
              sampleRate: 44_100,
              channels: 2,
              actualPreRollFrames: 0,
              completionReason: 'manual',
            });
          },
          dispose: async () => undefined,
        }),
        midiNoteMapping: 'C3',
        sleep: async () => undefined,
      }).done;
      IDBObjectStore.prototype.add = add;
      return {
        status: outcome.status,
        failure: outcome.failure,
        sounds: outcome.sounds.map((sound: { status: string }) => sound.status),
        names: await names(),
        opened: await opened(),
        exported: await exported(),
      };
    }, fullAt);
    const kept = Array.from({ length: fullAt ? fullAt - 1 : 12 }, (_, index) => index + 1),
      stored = kept.map((sound) => `Sound ${sound}`).sort();
    expect(result.status).toBe(fullAt ? 'failed' : 'completed');
    expect(result.sounds).toEqual(
      fullAt
        ? [...kept.map(() => 'saved'), 'unfinished', ...Array(12 - fullAt).fill('not-started')]
        : kept.map(() => 'saved'),
    );
    if (fullAt)
      expect(result.failure).toMatchObject({
        code: 'storage',
        sound: fullAt - 1,
        message: expect.stringMatching(/storage of this browser is full, so “Sound 7”/),
      });
    expect(result.names).toEqual({ presets: stored, summaries: stored });
    const folders = await readExport(result.exported);
    expect(Object.keys(folders)).toHaveLength(kept.length);
    for (const sound of kept) {
      const low = sound / 32,
        high = low + 0.5;
      expect(result.opened[`Sound ${sound}`]).toEqual([
        [60, high, -high],
        [48, low, -low],
      ]);
      expect(folders[`Sound ${sound}.preset`]).toEqual([
        [48, 'MIDI 48.wav', expect.closeTo(low, 1.7)],
        [60, 'MIDI 60.wav', expect.closeTo(high, 1.7)],
      ]);
    }
  });
