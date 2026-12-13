import { afterEach, describe, expect, it, vi } from 'vitest';
import { deflateRawSync } from 'node:zlib';
import { readFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import ts from 'typescript';
import { checkZip, checkFolder } from '../../../utils/presetChecker/check';
import { baseDrumJson } from '../../../components/drum/baseDrumJson';
import { baseMultisampleJson } from '../../../components/multisample/baseMultisampleJson';
import { sanitizeName } from '../../../utils/audio';
// The acceptance bound is independent of the production constant.
const ACCEPTANCE_BYTE_LIMIT = 268_435_456;
import { zipFixture, wavFixture, type ZipFixtureEntry } from './fixtures';

const enc = new TextEncoder();
const region = () => ({
  sample: 'Kick.wav',
  lokey: 0,
  hikey: 127,
  framecount: 4,
  'sample.start': 0,
  'sample.end': 4,
  'loop.start': 0,
  'loop.end': 4,
});
function preset(type = 'drum') {
  return { ...(type === 'drum' ? baseDrumJson : baseMultisampleJson), type, regions: [region()] };
}
function entries(patch: unknown = preset(), audio = wavFixture()): ZipFixtureEntry[] {
  return [
    { name: 'patch.json', data: enc.encode(JSON.stringify(patch)) },
    { name: 'Kick.wav', data: audio },
  ];
}
const asBlob = (data: Uint8Array) => new Blob([Uint8Array.from(data).buffer]);
const check = (files: ZipFixtureEntry[]) => checkZip(asBlob(zipFixture(files)));
const codes = (result: Awaited<ReturnType<typeof check>>) =>
  result.problems.map((problem) => problem.code);
function folder(files: ZipFixtureEntry[]) {
  return files.map((entry) => {
    const file = new File(
      [Uint8Array.from(entry.data ?? []).buffer],
      entry.name.split('/').at(-1)!,
    );
    Object.defineProperty(file, 'webkitRelativePath', { value: `Preset/${entry.name}` });
    return file;
  });
}
function aiff() {
  const bytes = new Uint8Array(62),
    v = new DataView(bytes.buffer);
  bytes.set(enc.encode('FORM'));
  v.setUint32(4, 54);
  bytes.set(enc.encode('AIFFCOMM'), 8);
  v.setUint32(16, 18);
  v.setUint16(20, 1);
  v.setUint32(22, 4);
  v.setUint16(26, 16);
  bytes.set([0x40, 0x0e, 0xac, 0x44, 0, 0, 0, 0, 0, 0], 28);
  bytes.set(enc.encode('SSND'), 38);
  v.setUint32(42, 16);
  return bytes;
}
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});
describe('preset problem classes', () => {
  it.each(['drum', 'multisampler'])(
    'accepts a valid %s template without modifying input',
    async (type) => {
      const input = zipFixture(entries(preset(type))),
        before = input.slice();
      expect((await checkZip(asBlob(input))).problems).toEqual([]);
      expect(input).toEqual(before);
    },
  );
  it('accepts AIFF header metadata without decoding', async () => {
    const files = entries(preset(), aiff());
    files[1].name = 'Kick.aif';
    const patch = preset();
    patch.regions[0].sample = 'Kick.aif';
    files[0].data = enc.encode(JSON.stringify(patch));
    expect((await check(files)).problems).toEqual([]);
  });
  it('reports missing patch.json', async () => {
    expect(codes(await check([{ name: 'Kick.wav', data: wavFixture() }]))).toContain(
      'missing-patch',
    );
  });
  it('reports invalid JSON without crashing', async () => {
    const files = entries();
    files[0].data = enc.encode('{');
    expect(codes(await check(files))).toContain('invalid-json');
  });
  it('warns for unknown type and skips region validation', async () => {
    const patch = { ...preset('unknown'), regions: 'unrecognized schema' };
    const problems = (await check(entries(patch))).problems;
    expect(problems).toEqual([
      expect.objectContaining({
        code: 'unknown-type',
        severity: 'warning',
        message: expect.stringContaining('drum and multisample presets only'),
      }),
    ]);
  });
  it.each([
    [
      'missing sample',
      'missing-sample',
      (p: ReturnType<typeof preset>) => {
        p.regions[0].sample = 'gone.wav';
      },
    ],
    [
      'inverted keys',
      'key-range',
      (p: ReturnType<typeof preset>) => {
        p.regions[0].lokey = 60;
        p.regions[0].hikey = 50;
      },
    ],
    [
      'out-of-range keys',
      'key-range',
      (p: ReturnType<typeof preset>) => {
        p.regions[0].lokey = 128;
      },
    ],
    [
      'overlap',
      'overlap',
      (p: ReturnType<typeof preset>) => {
        p.regions.push({ ...region(), lokey: 60 });
      },
    ],
    [
      'duplicate range',
      'overlap',
      (p: ReturnType<typeof preset>) => {
        p.regions.push(region());
      },
    ],
    [
      'frame mismatch',
      'framecount',
      (p: ReturnType<typeof preset>) => {
        p.regions[0].framecount = 99;
      },
    ],
    [
      'in point',
      'marker-bounds',
      (p: ReturnType<typeof preset>) => {
        p.regions[0]['sample.start'] = -1;
      },
    ],
    [
      'out point',
      'marker-bounds',
      (p: ReturnType<typeof preset>) => {
        p.regions[0]['sample.end'] = 99;
      },
    ],
    [
      'loop point',
      'marker-bounds',
      (p: ReturnType<typeof preset>) => {
        p.regions[0]['loop.end'] = 99;
      },
    ],
    [
      'reference traversal',
      'unsafe-path',
      (p: ReturnType<typeof preset>) => {
        p.regions[0].sample = '../Kick.wav';
      },
    ],
  ] as const)('reports %s', async (_name, code, mutate) => {
    const patch = preset();
    mutate(patch);
    expect(codes(await check(entries(patch)))).toContain(code);
  });
  it('warns for unreferenced audio', async () => {
    const problems = (await check([...entries(), { name: 'Spare.wav', data: wavFixture() }]))
      .problems;
    expect(problems).toContainEqual(
      expect.objectContaining({
        code: 'unreferenced-audio',
        severity: 'warning',
        path: 'Spare.wav',
      }),
    );
  });
  it.each(['drum', 'multisampler'])(
    'applies the type-specific region limit for %s',
    async (type) => {
      const patch = preset(type);
      patch.regions = Array.from({ length: 25 }, (_, i) => ({ ...region(), lokey: i, hikey: i }));
      expect((await check(entries(patch))).problems).toContainEqual(
        expect.objectContaining({
          code: 'region-limit',
          severity: type === 'drum' ? 'error' : 'warning',
        }),
      );
    },
  );
  it('accepts canonical case-insensitive sample references', async () => {
    const patch = preset();
    patch.regions[0].sample = 'KICK.WAV';
    expect((await check(entries(patch))).problems).toEqual([]);
  });
  it('warns for a preserved native rate outside explicit conversion targets', async () => {
    expect((await check(entries(preset(), wavFixture({ rate: 48000 })))).problems).toEqual([
      expect.objectContaining({ code: 'sample-rate', severity: 'warning' }),
    ]);
  });
  it('reports unsupported WAV PCM depth', async () => {
    expect(codes(await check(entries(preset(), wavFixture({ depth: 32 }))))).toContain('bit-depth');
  });
  it('matches general export filename sanitization', async () => {
    for (const name of ['Kick #1 (L).wav', 'Bad_name.wav', 'Bad?.wav']) {
      const p = preset();
      p.regions[0].sample = name;
      const files = entries(p);
      files[1].name = name;
      expect(codes(await check(files)).includes('filename')).toBe(sanitizeName(name) !== name);
    }
  });
});
describe('hostile headers, namespace and folder bounds', () => {
  it.each([
    ['three channels', wavFixture({ channels: 3 }), 'audio-channels'],
    ['384 kHz', wavFixture({ rate: 384000 }), 'audio-rate'],
    ['oversized data', wavFixture({ dataSize: 100000 }), 'audio-truncated'],
    ['truncated header', new Uint8Array([82, 73, 70, 70]), 'audio-truncated'],
  ] as const)('rejects %s before header-sized allocation', async (_name, audio, code) => {
    expect(codes(await check(entries(preset(), audio)))).toContain(code);
  });
  it('rejects truncated AIFF extents', async () => {
    const bytes = aiff().slice(0, -1),
      files = entries(preset(), bytes);
    files[1].name = 'Kick.aif';
    expect(codes(await check(files))).toContain('audio-truncated');
  });
  it.each(['../evil', '/evil', 'C:\\evil', '\\\\host\\evil'])(
    'rejects unsafe entry %s',
    async (name) => {
      expect(codes(await check([...entries(), { name }]))).toContain('unsafe-path');
    },
  );
  it('normalizes backslash paths and resolves references in that namespace', async () => {
    const p = preset();
    p.regions[0].sample = 'Samples\\Kick.wav';
    const files = entries(p);
    files[1].name = 'Samples/Kick.wav';
    expect((await check(files)).problems).toEqual([]);
  });
  it.each([
    ['patch.json', 'patch.json'],
    ['Kick.wav', 'kick.wav'],
    ['Café.wav', 'Cafe\u0301.wav'],
    ['STRASSE.wav', 'Straße.wav'],
  ])('rejects collisions %s and %s', async (a, b) => {
    expect(codes(await check([{ name: a }, { name: b }]))).toContain('path-collision');
  });
  it('rejects UNIX symlink attributes', async () => {
    expect(
      codes(await check([...entries(), { name: 'link', external: 0o120777 << 16 }])),
    ).toContain('symlink');
  });
  it('strips only the folder picker ancestor and leaves files byte-identical', async () => {
    const files = folder(entries()),
      before = await Promise.all(files.map((f) => f.arrayBuffer()));
    expect((await checkFolder(files)).problems).toEqual([]);
    expect(await Promise.all(files.map((f) => f.arrayBuffer()))).toEqual(before);
  });
  it('rejects folder collisions and traversal after stripping the top folder', async () => {
    expect(codes(await checkFolder(folder([{ name: '../evil' }])))).toContain('unsafe-path');
    expect(codes(await checkFolder(folder([{ name: 'A.wav' }, { name: 'a.wav' }])))).toContain(
      'path-collision',
    );
  });
  it('rejects folder entry 513 before reading bytes', async () => {
    const files = folder(Array.from({ length: 513 }, (_, i) => ({ name: `${i}` })));
    const slice = vi.spyOn(Blob.prototype, 'slice');
    expect(codes(await checkFolder(files))).toContain('entry-limit');
    expect(slice).not.toHaveBeenCalled();
  });
  it('counts real folder bytes and stops the shared budget before a later file', async () => {
    // Repeated references to one immutable backing buffer keep this >256 MiB fixture cheap.
    const chunk = new Uint8Array(1024 * 1024),
      files = folder([{ name: 'patch.json', data: enc.encode(JSON.stringify(preset('unknown'))) }]);
    const large = new File(
      Array.from({ length: 256 }, () => chunk),
      'huge.bin',
    );
    Object.defineProperty(large, 'webkitRelativePath', { value: 'Preset/huge.bin' });
    const later = new File(['later'], 'later.bin');
    Object.defineProperty(later, 'webkitRelativePath', { value: 'Preset/later.bin' });
    const laterRead = vi.spyOn(later, 'slice');
    const result = await checkFolder([...files, large, later]);
    expect(codes(result)).toContain('byte-limit');
    expect(result.bytesRead).toBeGreaterThan(ACCEPTANCE_BYTE_LIMIT);
    expect(laterRead).not.toHaveBeenCalled();
  });
  it('keeps folder input working without raw-deflate support', async () => {
    vi.stubGlobal('DecompressionStream', undefined);
    expect((await checkFolder(folder(entries()))).problems).toEqual([]);
  });
  it('contains malformed ZIP errors in the public result', async () => {
    expect(codes(await checkZip(asBlob(new Uint8Array([1, 2, 3]))))).toContain('zip-invalid');
  });
  it('contains hostile JSON structures and excessive nesting', async () => {
    const p = { ...preset(), regions: null };
    expect(codes(await check(entries(p)))).toContain('invalid-patch');
    expect(
      codes(await check(entries({ ...preset(), hostile: JSON.parse('{"__proto__":{}}') }))),
    ).toContain('invalid-json');
    expect(
      codes(
        await check(
          entries({
            ...preset(),
            deep: Array.from({ length: 40 }).reduce<unknown>((value) => [value], 0),
          }),
        ),
      ),
    ).toContain('invalid-json');
  });
  it('never imports a decoder or React, creates audio contexts, decodes audio, or uses the network', async () => {
    const seen = new Set<string>();
    function visit(path: string) {
      if (seen.has(path)) return;
      seen.add(path);
      const text = readFileSync(path, 'utf8');
      for (const imported of ts.preProcessFile(text, true, true).importedFiles) {
        expect(imported.fileName).not.toMatch(
          /react|audioFormats|nativeAudioDecoder|audioContext|\/audio$/,
        );
        if (imported.fileName.startsWith('.'))
          visit(resolve(dirname(path), imported.fileName + '.ts'));
      }
    }
    visit(resolve('src/utils/presetChecker/check.ts'));
    const audio = vi.fn(() => {
        throw new Error('Audio forbidden');
      }),
      network = vi.fn(() => {
        throw new Error('Network forbidden');
      });
    vi.stubGlobal('AudioContext', audio);
    vi.stubGlobal('OfflineAudioContext', audio);
    vi.stubGlobal('fetch', network);
    expect((await check(entries())).problems).toEqual([]);
    expect(audio).not.toHaveBeenCalled();
    expect(network).not.toHaveBeenCalled();
  });
  it('streams a deflated audio header with an understated entry size without trusting it', async () => {
    const audio = wavFixture({ frames: 100000 });
    const p = preset();
    p.regions[0].framecount = 100000;
    p.regions[0]['sample.end'] = 100000;
    p.regions[0]['loop.end'] = 100000;
    const files = entries(p);
    files[1] = { name: 'Kick.wav', compressed: deflateRawSync(audio), method: 8, declaredSize: 1 };
    const result = await check(files);
    expect(result.bytesRead).toBeGreaterThanOrEqual(audio.length);
    expect(codes(result)).toContain('zip-size');
  });
});

describe('metadata boundary regressions', () => {
  it('warns when a region references an audio format this header checker cannot verify', async () => {
    const patch = preset();
    patch.regions[0].sample = 'Kick.mp3';
    const files = entries(patch);
    files[1] = { name: 'Kick.mp3', data: new Uint8Array([1, 2, 3]) };
    expect((await check(files)).problems).toContainEqual(
      expect.objectContaining({ code: 'audio-encoding', severity: 'warning', path: 'Kick.mp3' }),
    );
  });
  it('rejects a start marker at the exclusive frame endpoint even without an end marker', async () => {
    const patch = preset();
    const r: Record<string, unknown> = patch.regions[0];
    r['sample.start'] = 4;
    delete r['sample.end'];
    expect(codes(await check(entries(patch)))).toContain('marker-bounds');
  });
  it('reports the entries and real bytes checked for a valid preset', async () => {
    const result = await check(entries());
    expect(result.entries).toBe(2);
    expect(result.bytesRead).toBeGreaterThan(52);
    expect(result.problems).toEqual([]);
  });
  it('rejects a truncated deflate stream without throwing from the public API', async () => {
    const compressed = deflateRawSync(enc.encode('untrusted')).slice(0, -2);
    expect(
      (await check([{ name: 'patch.json', compressed, method: 8, declaredSize: 9 }])).problems.some(
        (problem) => problem.severity === 'error',
      ),
    ).toBe(true);
  });
  it('rejects already aborted checks before reading input', async () => {
    const controller = new AbortController();
    controller.abort();
    const input = asBlob(zipFixture(entries()));
    const read = vi.spyOn(input, 'slice');
    await expect(checkZip(input, { signal: controller.signal })).rejects.toMatchObject({
      name: 'AbortError',
    });
    expect(read).not.toHaveBeenCalled();
  });
});

it('warns for a non-string preset type without coercing untrusted JSON objects', async () => {
  const patch = { ...preset(), type: { toString: null }, regions: 'unknown schema' };
  expect((await check(entries(patch))).problems).toEqual([
    expect.objectContaining({ code: 'unknown-type', severity: 'warning' }),
  ]);
});

it('explains that drum export drops regions beyond 24 while retaining the error classification', async () => {
  const patch = preset();
  patch.regions = Array.from({ length: 25 }, (_, i) => ({ ...region(), lokey: i, hikey: i }));
  const problem = (await check(entries(patch))).problems.find((p) => p.code === 'region-limit');
  expect(problem?.severity).toBe('error');
  expect(problem?.message).toMatch(/export writes at most 24/);
  expect(problem?.message).toMatch(/extras are dropped/);
  expect(problem?.message).toMatch(/device behaviour is unverified/);
});

it('reports inversion with both MIDI keys in range', async () => {
  const patch = preset();
  patch.regions[0].lokey = 60;
  patch.regions[0].hikey = 50;
  expect((await check(entries(patch))).problems).toContainEqual(
    expect.objectContaining({ severity: 'error', code: 'key-range' }),
  );
});

describe('review per-sample diagnostics', () => {
  it('reports three distinct missing samples by their referenced paths', async () => {
    const patch = preset();
    patch.regions = ['Lost A.wav', 'Lost B.wav', 'Lost C.wav'].map((sample, i) => ({
      ...region(),
      sample,
      lokey: i,
      hikey: i,
    }));
    expect(
      (await check(entries(patch))).problems
        .filter((p) => p.code === 'missing-sample')
        .map((p) => p.path),
    ).toEqual(['Lost A.wav', 'Lost B.wav', 'Lost C.wav']);
  });
  it('keeps two inverted key ranges for the same referenced sample distinct', async () => {
    const patch = preset();
    patch.regions = [
      { ...region(), lokey: 60, hikey: 50 },
      { ...region(), lokey: 70, hikey: 65 },
    ];
    const problems = (await check(entries(patch))).problems.filter((p) => p.code === 'key-range');
    expect(problems.map((p) => p.path)).toEqual(['Kick.wav', 'Kick.wav']);
    expect(problems[0]?.message).toContain('Region 1');
    expect(problems[1]?.message).toContain('Region 2');
  });
  it('keeps two inverted marker ranges for the same referenced sample distinct', async () => {
    const patch = preset();
    patch.regions = [
      { ...region(), lokey: 0, hikey: 60, 'sample.start': 3, 'sample.end': 1 },
      { ...region(), lokey: 61, hikey: 127, 'sample.start': 2, 'sample.end': 1 },
    ];
    const problems = (await check(entries(patch))).problems.filter(
      (p) => p.code === 'marker-bounds',
    );
    expect(problems.map((p) => p.path)).toEqual(['Kick.wav', 'Kick.wav']);
    expect(problems[0]?.message).toContain('Region 1');
    expect(problems[1]?.message).toContain('Region 2');
  });
  it('caps retained problems at 128 plus an exact and N more summary without counting duplicates twice', async () => {
    const patch = preset();
    patch.regions = Array.from({ length: 130 }, (_, i) => ({
      ...region(),
      sample: `Lost ${i}.wav`,
      lokey: 0,
      hikey: 0,
    }));
    patch.regions.push({ ...patch.regions[0] }, { ...patch.regions[1] });
    const result = await check([{ name: 'patch.json', data: enc.encode(JSON.stringify(patch)) }]);
    // 130 missing-file problems + the drum region limit + one overlap = 132 unique problems.
    expect(result.problems).toHaveLength(129);
    expect(result.problems.at(-1)).toEqual({
      severity: 'error',
      code: 'problems-truncated',
      message: 'and 4 more problems (4 errors, 0 warnings).',
    });
  });
  it('retains errors ahead of warnings at the output cap and counts evicted warnings', async () => {
    const patch = preset();
    patch.regions[0].sample = 'gone.wav';
    const files = [
      { name: 'patch.json', data: enc.encode(JSON.stringify(patch)) },
      ...Array.from({ length: 140 }, (_, i) => ({
        name: `Spare ${i}.wav`,
        data: wavFixture({ rate: 48000 }),
      })),
    ];
    const result = await check(files);
    // 140 rate warnings + 140 unreferenced warnings + one missing-file error = 281.
    expect(result.problems).toHaveLength(129);
    expect(result.problems).toContainEqual(
      expect.objectContaining({ severity: 'error', code: 'missing-sample', path: 'gone.wav' }),
    );
    expect(result.problems.at(-1)).toEqual({
      severity: 'warning',
      code: 'problems-truncated',
      message: 'and 153 more problems (0 errors, 153 warnings).',
    });
  });
});
