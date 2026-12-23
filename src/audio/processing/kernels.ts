import type { PcmAudio } from './pcm';
import { cleanupPcm, type CleanupOptions, type CleanupResult } from './cleanupKernel';
import { conditionPcm, type ConditionOptions, type ConditionResult } from './conditionKernel';
import { decodePcmBytes, type PcmLayout } from './decodeKernel';
import { encodeAiff, type AiffEncoding } from './encodeAiff';
import { encodeWav, type WavEncoding } from './encodeWav';

/** Every job, with the messages it takes and returns. Worker and main thread share the code. */
export interface PcmJobs {
  cleanup: { input: { audio: PcmAudio; options: CleanupOptions }; output: CleanupResult };
  condition: { input: { audio: PcmAudio; options: ConditionOptions }; output: ConditionResult };
  encode: {
    input: { audio: PcmAudio } & (
      | { format: 'wav'; options: WavEncoding }
      | { format: 'aiff'; options: AiffEncoding }
    );
    output: ArrayBuffer;
  };
  decode: { input: { bytes: ArrayBuffer; layout: PcmLayout }; output: Float32Array[] };
}
export type PcmJobKind = keyof PcmJobs;

const kernels: { [K in PcmJobKind]: (input: PcmJobs[K]['input']) => PcmJobs[K]['output'] } = {
  cleanup: ({ audio, options }) => cleanupPcm(audio, options),
  condition: ({ audio, options }) => conditionPcm(audio, options),
  encode: (input) =>
    input.format === 'wav'
      ? encodeWav(input.audio, input.options)
      : encodeAiff(input.audio, input.options),
  decode: ({ bytes, layout }) => decodePcmBytes(bytes, layout),
};

/** The input belongs to the kernel, which may overwrite it. */
export function runPcmKernel<K extends PcmJobKind>(
  kind: K,
  input: PcmJobs[K]['input'],
): PcmJobs[K]['output'] {
  return kernels[kind](input);
}

export interface PcmRequest<K extends PcmJobKind = PcmJobKind> {
  generation: number;
  kind: K;
  input: PcmJobs[K]['input'];
}
export type PcmReply =
  | { type: 'ready' }
  /** A request arrived but could not be read, so its generation is unknown. */
  | { type: 'unreadable' }
  | { type: 'done'; generation: number; output: PcmJobs[PcmJobKind]['output'] }
  | { type: 'failed'; generation: number; error: { name: string; message: string } };

/** Every distinct buffer in a message, so audio is moved between threads instead of cloned. */
export function transferables(value: unknown, found = new Set<ArrayBuffer>()): Set<ArrayBuffer> {
  if (value instanceof ArrayBuffer) found.add(value);
  else if (ArrayBuffer.isView(value)) transferables(value.buffer, found);
  else if (value && typeof value === 'object')
    for (const item of Object.values(value)) transferables(item, found);
  return found;
}

export function answerPcmRequest({ generation, kind, input }: PcmRequest): {
  reply: PcmReply;
  transfer: ArrayBuffer[];
} {
  try {
    const output = runPcmKernel(kind, input);
    return { reply: { type: 'done', generation, output }, transfer: [...transferables(output)] };
  } catch (cause) {
    const error =
      cause instanceof Error
        ? { name: cause.name, message: cause.message }
        : { name: 'UnknownError', message: String(cause) };
    return { reply: { type: 'failed', generation, error }, transfer: [] };
  }
}
