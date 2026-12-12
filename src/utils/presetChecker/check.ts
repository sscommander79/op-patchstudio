import { CheckerError, CHUNK_BYTES, MAX_ENTRIES, countBytes } from './types';
import type { ByteBudget, CheckerEntry, Problem } from './types';
import { canonicalPath, collisionKey } from './paths';
import { readZip } from './zip';
import { scanAudio, type HeaderMetadata } from './headers';

export interface CheckResult {
  problems: Problem[];
  bytesRead: number;
  entries: number;
}
export interface CheckOptions {
  signal?: AbortSignal;
  onProgress?: (path: string, bytes: number) => void;
}
const record = (value: unknown): value is Record<string, unknown> =>
  value !== null && typeof value === 'object' && !Array.isArray(value);
const audioPath = (path: string) => /\.(wav|aif|aiff|aifc)$/i.test(path);
const integer = (value: unknown, max: number) =>
  typeof value === 'number' && Number.isInteger(value) && value >= 0 && value <= max;

function folderEntries(files: readonly File[]): CheckerEntry[] {
  if (files.length > MAX_ENTRIES)
    throw new CheckerError('entry-limit', 'Preset exceeds 512 browser-provided files.');
  return files.map((file) => {
    const relative = file.webkitRelativePath || file.name;
    const slash = relative.indexOf('/');
    if (slash === 0 || ['.', '..'].includes(relative.slice(0, slash)))
      throw new CheckerError('unsafe-path', 'Invalid folder-picker ancestor.');
    const name = slash < 0 ? relative : relative.slice(slash + 1);
    return {
      name,
      rawName: new TextEncoder().encode(name),
      directory: false,
      external: 0,
      host: 0,
      flags: 0,
      method: 0,
      declaredSize: file.size,
      chunks: async function* (budget) {
        for (let offset = 0; ; offset += CHUNK_BYTES) {
          budget.signal?.throwIfAborted();
          const chunk = new Uint8Array(
            await file.slice(offset, offset + CHUNK_BYTES).arrayBuffer(),
          );
          if (!chunk.length) return;
          countBytes(budget, chunk.length);
          yield chunk;
          if (chunk.length < CHUNK_BYTES) return;
        }
      },
    };
  });
}
async function parseJson(source: AsyncGenerator<Uint8Array>) {
  const chunks: Uint8Array[] = [];
  let length = 0;
  for await (const chunk of source) {
    length += chunk.length;
    if (length > 2 * 1024 * 1024)
      throw new CheckerError('invalid-json', 'patch.json exceeds the 2 MiB JSON limit.');
    chunks.push(chunk);
  }
  const bytes = new Uint8Array(length);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.length;
  }
  let json: unknown;
  try {
    json = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes));
  } catch {
    throw new CheckerError('invalid-json', 'patch.json is not valid UTF-8 JSON.');
  }
  const pending = [{ value: json, depth: 0 }];
  let count = 0;
  while (pending.length) {
    const { value, depth } = pending.pop()!;
    if (++count > 100000 || depth > 32)
      throw new CheckerError('invalid-json', 'JSON is too complex or deeply nested.');
    if (record(value) || Array.isArray(value)) {
      for (const [key, item] of Object.entries(value)) {
        if (['__proto__', 'constructor', 'prototype'].includes(key))
          throw new CheckerError('invalid-json', 'JSON contains a forbidden object key.');
        pending.push({ value: item, depth: depth + 1 });
      }
    }
  }
  return json;
}
async function run(
  load: () => Promise<CheckerEntry[]>,
  options: CheckOptions,
): Promise<CheckResult> {
  const budget: ByteBudget = { bytes: 0, signal: options.signal },
    problems: Problem[] = [];
  let count = 0,
    active: string | undefined;
  const seenProblems = new Set<string>();
  const omitted = { error: 0, warning: 0 };
  const add = (
    severity: Problem['severity'],
    code: string,
    path: string | undefined,
    message: string,
    regionIndex?: number,
  ) => {
    const identity = JSON.stringify([
      code,
      path === undefined ? null : collisionKey(path),
      regionIndex,
    ]);
    if (seenProblems.has(identity)) return;
    seenProblems.add(identity);
    if (problems.length < 128) {
      problems.push({ severity, code, path, message });
      return;
    }
    // Keep errors visible even when earlier files filled the display budget with warnings.
    if (severity === 'error') {
      for (let index = problems.length - 1; index >= 0; index--) {
        if (problems[index].severity !== 'warning') continue;
        problems.splice(index, 1);
        problems.push({ severity, code, path, message });
        omitted.warning++;
        return;
      }
    }
    omitted[severity]++;
  };
  const finish = (): CheckResult => {
    const more = omitted.error + omitted.warning;
    const result = problems.slice();
    if (more)
      result.push({
        severity: omitted.error ? 'error' : 'warning',
        code: 'problems-truncated',
        message: `and ${more} more problems (${omitted.error} errors, ${omitted.warning} warnings).`,
      });
    return { problems: result, bytesRead: budget.bytes, entries: count };
  };
  const failure = (error: unknown, path?: string) => {
    options.signal?.throwIfAborted();
    if (error instanceof CheckerError) add('error', error.code, path, error.message);
    else
      add(
        'error',
        'read-error',
        path,
        'The preset could not be read. It may be damaged or unavailable.',
      );
  };
  try {
    options.signal?.throwIfAborted();
    const entries = await load();
    count = entries.length;
    const paths: string[] = [],
      seen = new Set<string>();
    for (const entry of entries) {
      active = entry.name;
      if (entry.host === 3 && ((entry.external >>> 16) & 0o170000) === 0o120000)
        add('error', 'symlink', entry.name, 'ZIP symlink records are not allowed.');
      try {
        const path = canonicalPath(entry.name),
          key = collisionKey(path);
        if (seen.has(key))
          add(
            'error',
            'path-collision',
            path,
            'Duplicate or colliding entry paths are not allowed.',
          );
        seen.add(key);
        paths.push(path);
      } catch (error) {
        failure(error, entry.name);
        paths.push('');
      }
    }
    if (problems.length) return finish();
    const namespace = new Map(
      entries.map((entry, index) => [collisionKey(paths[index]), { entry, path: paths[index] }]),
    );
    const patch = namespace.get('patch.json');
    const received = new Map<CheckerEntry, number>();
    async function* content(entry: CheckerEntry) {
      let actual = 0;
      for await (const chunk of entry.chunks(budget)) {
        actual += chunk.length;
        received.set(entry, actual);
        yield chunk;
      }
      if (entry.declaredSize !== actual)
        throw new CheckerError(
          'zip-size',
          'Declared entry size differs from actual streamed bytes.',
        );
    }
    let json: unknown;
    if (!patch || patch.entry.directory)
      add('error', 'missing-patch', 'patch.json', 'The preset has no patch.json file at its root.');
    else {
      active = patch.path;
      options.onProgress?.(active, budget.bytes);
      try {
        json = await parseJson(content(patch.entry));
      } catch (error) {
        if (error instanceof CheckerError && error.code === 'byte-limit') throw error;
        failure(error, active);
      }
    }
    const known =
      record(json) && typeof json.type === 'string' && ['drum', 'multisampler'].includes(json.type);
    if (json !== undefined && !record(json))
      add('error', 'invalid-patch', 'patch.json', 'Preset JSON must be an object.');
    else if (record(json) && !known)
      add(
        'warning',
        'unknown-type',
        'patch.json',
        'This checker validates drum and multisample presets only; this preset type is unverified on device.',
      );
    const headers = new Map<string, HeaderMetadata>();
    for (const [key, { entry, path }] of namespace) {
      if (entry === patch?.entry) continue;
      active = path;
      options.signal?.throwIfAborted();
      options.onProgress?.(path, budget.bytes);
      try {
        if (known && audioPath(path) && !entry.directory) {
          // Policy mirrors audio.ts::sanitizeName, whose module also imports audio decoders.
          if (/[^a-zA-Z0-9 #\-().]/.test(path.split('/').at(-1)!))
            add(
              'error',
              'filename',
              path,
              'Filename contains characters removed by the app’s export sanitization (sanitizeName).',
            );
          const header = await scanAudio(content(entry));
          headers.set(key, header);
          if ((received.get(entry) ?? 0) > entry.declaredSize)
            add(
              'error',
              'zip-size',
              path,
              'Declared entry size is smaller than actual streamed bytes.',
            );
          if (![11025, 22050, 44100].includes(header.rate))
            add(
              'warning',
              'sample-rate',
              path,
              'This native sample rate is outside the app’s explicit conversion targets; unverified on device.',
            );
          if (header.encoding === 'unknown')
            add(
              'warning',
              'audio-encoding',
              path,
              'This audio encoding is unverified on device; frame counts and markers could not be checked.',
            );
          else {
            const depths =
              header.format === 'wav'
                ? [8, 12, 16, 24]
                : header.encoding === 'float'
                  ? [32, 64]
                  : [8, 12, 16, 24, 32];
            if (
              !depths.includes(header.depth) ||
              (header.format === 'wav' && header.encoding === 'float')
            )
              add(
                'error',
                'bit-depth',
                path,
                'Audio encoding or bit depth is outside this format’s export policy (getSupportedBitDepths / exportBitDepth).',
              );
          }
        } else {
          for await (const _chunk of content(entry)) {
            /* bound every byte, including unused entries */
          }
        }
      } catch (error) {
        if (error instanceof CheckerError && error.code === 'byte-limit') throw error;
        failure(error, path);
      }
    }
    if (known && record(json)) {
      if (!Array.isArray(json.regions))
        add('error', 'invalid-patch', 'patch.json', 'Preset regions must be an array.');
      else {
        if (json.regions.length > 24)
          add(
            json.type === 'drum' ? 'error' : 'warning',
            'region-limit',
            'patch.json',
            json.type === 'drum'
              ? 'More than 24 drum regions; this app’s export writes at most 24 (extras are dropped), so the device behaviour is unverified.'
              : 'More than 24 multisample regions is unverified on device.',
          );
        const references = new Set<string>(),
          ranges: { low: number; high: number }[] = [];
        for (const [regionIndex, region] of json.regions.entries()) {
          if (!record(region)) {
            add('error', 'invalid-patch', 'patch.json', 'Each region must be an object.');
            continue;
          }
          let key: string | undefined;
          let referencePath: string | undefined;
          if (typeof region.sample === 'string') {
            try {
              referencePath = canonicalPath(region.sample);
              key = collisionKey(referencePath);
              referencePath = namespace.get(key)?.path ?? referencePath;
            } catch (error) {
              failure(error, 'patch.json');
            }
          }
          const low = region.lokey,
            high = region.hikey;
          if (!integer(low, 127) || !integer(high, 127) || Number(low) > Number(high))
            add(
              'error',
              'key-range',
              referencePath ?? 'patch.json',
              `Region ${regionIndex + 1}: key ranges must be ordered whole MIDI values from 0 to 127.`,
              regionIndex,
            );
          else ranges.push({ low: Number(low), high: Number(high) });
          if (typeof region.sample !== 'string') {
            add('error', 'invalid-patch', 'patch.json', 'Each region needs a sample path.');
            continue;
          }
          if (key === undefined) continue;
          references.add(key);
          const target = namespace.get(key);
          if (!target || target.entry.directory) {
            add(
              'error',
              'missing-sample',
              referencePath,
              `Region references a missing sample: ${region.sample}`,
            );
            continue;
          }
          if (!audioPath(target.path))
            add(
              'warning',
              'audio-encoding',
              target.path,
              'This checker reads WAV and AIFF headers only; this sample format is unverified on device.',
            );
          const header = headers.get(key);
          if (header?.frames === undefined) continue;
          if (region.framecount !== header.frames)
            add(
              'error',
              'framecount',
              target.path,
              'Region framecount does not match the audio file’s verified frame count.',
            );
          const frames = header.frames;
          for (const field of [
            'sample.start',
            'sample.end',
            'loop.start',
            'loop.end',
            'loop.crossfade',
          ])
            if (region[field] !== undefined && !integer(region[field], frames))
              add(
                'error',
                'marker-bounds',
                target.path,
                `Region ${regionIndex + 1}: Sample or loop points lie outside the verified audio frames.`,
                regionIndex,
              );
          for (const field of ['sample.start', 'loop.start'])
            if (typeof region[field] === 'number' && Number(region[field]) >= frames)
              add(
                'error',
                'marker-bounds',
                target.path,
                `Region ${regionIndex + 1}: Start points must precede the exclusive frame endpoint.`,
                regionIndex,
              );
          for (const prefix of ['sample', 'loop'])
            if (
              typeof region[`${prefix}.start`] === 'number' &&
              typeof region[`${prefix}.end`] === 'number' &&
              Number(region[`${prefix}.start`]) >= Number(region[`${prefix}.end`])
            )
              add(
                'error',
                'marker-bounds',
                target.path,
                `Region ${regionIndex + 1}: Sample or loop start must precede its end.`,
                regionIndex,
              );
        }
        ranges.sort((a, b) => a.low - b.low);
        let highest = -1;
        for (const range of ranges) {
          if (range.low <= highest)
            add('error', 'overlap', 'patch.json', 'Region key ranges overlap or are duplicated.');
          highest = Math.max(highest, range.high);
        }
        for (const [key, { entry, path }] of namespace)
          if (!entry.directory && audioPath(path) && !references.has(key))
            add(
              'warning',
              'unreferenced-audio',
              path,
              'No region references this audio file; unverified on device.',
            );
      }
    }
  } catch (error) {
    failure(error, active);
  }
  return finish();
}
export function checkZip(file: Blob, options: CheckOptions = {}): Promise<CheckResult> {
  return run(() => readZip(file), options);
}
export function checkFolder(
  files: readonly File[],
  options: CheckOptions = {},
): Promise<CheckResult> {
  return run(async () => folderEntries(files), options);
}
