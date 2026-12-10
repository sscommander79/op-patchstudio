import { parseWavHeader } from './wavHeader';
import { parseCommChunk } from './aifParser';
import { audioContextManager } from './audioContext';
import { MINIMUM_SOURCE_SAMPLE_RATE, sampleRatesEqual } from './sampleRate';

export interface NativeAudioHeader {
  sampleRate: number;
  channels: number;
  frames: number;
  bitDepth: number;
  dataOffset: number;
  dataLength: number;
  littleEndian: boolean;
  unsigned8: boolean;
  encoding: 'pcm' | 'float' | 'browser';
  estimatedFrames?: boolean;
  blockAlign?: number;
}
export interface NativeDecodedAudio {
  sampleRate: number;
  channelData: Float32Array[];
}
function id(view: DataView, offset: number) {
  return String.fromCharCode(...new Uint8Array(view.buffer, view.byteOffset + offset, 4));
}
/** Parse storage dimensions before allocating or transferring bytes to a browser decoder. */
export function parseNativeAudioHeader(bytes: ArrayBuffer): NativeAudioHeader {
  const view = new DataView(bytes);
  if (bytes.byteLength < 12) throw new Error('Truncated audio header');
  const wav = id(view, 0) === 'RIFF' && id(view, 8) === 'WAVE';
  const aiff = id(view, 0) === 'FORM' && ['AIFF', 'AIFC'].includes(id(view, 8));
  if (!wav && !aiff) throw new Error('Expected WAV, AIFF or AIFC source header');
  let header: NativeAudioHeader | undefined;
  let soundOffset = -1,
    soundSize = 0,
    blockAlign: number | undefined;
  const wavHeader = wav ? parseWavHeader(view) : undefined;
  for (let offset = 12; offset + 8 <= bytes.byteLength; ) {
    const chunk = id(view, offset),
      size = view.getUint32(offset + 4, wav),
      start = offset + 8;
    if (wav && chunk === 'fmt ' && size >= 16 && start + 16 <= bytes.byteLength)
      blockAlign = view.getUint16(start + 12, true);
    if (wavHeader && chunk === 'data' && soundOffset < 0) {
      soundOffset = start;
      const available = bytes.byteLength - start;
      soundSize = size === 0 ? available : Math.min(size, available);
    }
    if (soundOffset >= 0 && (header || (wavHeader && blockAlign !== undefined))) break;
    if (start + size > bytes.byteLength) throw new Error(`Truncated ${chunk} chunk`);
    if (aiff && chunk === 'COMM') {
      const comm = parseCommChunk(view, bytes, start, size, id(view, 8));
      const pcm =
        id(view, 8) === 'AIFF' || ['NONE', 'twos', 'sowt'].includes(comm.compressionType ?? 'NONE');
      header = {
        sampleRate: comm.rawSampleRate,
        channels: comm.channels,
        frames: comm.numSampleFrames,
        bitDepth: comm.bitDepth,
        littleEndian: comm.isLittleEndian,
        unsigned8: false,
        encoding: comm.isFloat ? 'float' : pcm ? 'pcm' : 'browser',
        dataOffset: 0,
        dataLength: 0,
      };
    }
    if (aiff && chunk === 'SSND' && soundOffset < 0) {
      if (size < 8) throw new Error('Truncated SSND chunk');
      const displacement = view.getUint32(start);
      if (displacement > size - 8) throw new Error('Invalid SSND offset');
      soundOffset = start + 8 + displacement;
      soundSize = size - 8 - displacement;
    }
    if (soundOffset >= 0 && header) break;
    offset = start + size + (size & 1);
  }
  if (wavHeader) {
    header = {
      sampleRate: wavHeader.sampleRate,
      channels: wavHeader.channels,
      frames: Math.floor(soundSize / (blockAlign ?? 0)),
      bitDepth: wavHeader.containerBitDepth,
      littleEndian: true,
      unsigned8: true,
      encoding: wavHeader.isFloat ? 'float' : wavHeader.format === 'PCM' ? 'pcm' : 'browser',
      blockAlign,
      dataOffset: 0,
      dataLength: 0,
    };
  }
  if (!header || soundOffset < 0)
    throw new Error('Audio decode failed: missing audio dimensions or sound data');
  Object.assign(header, { dataOffset: soundOffset, dataLength: soundSize });
  header.estimatedFrames = header.encoding === 'browser';
  const { channels, frames, sampleRate, bitDepth, encoding } = header;
  if (
    encoding !== 'browser' &&
    blockAlign !== undefined &&
    blockAlign < channels * Math.ceil(bitDepth / 8)
  )
    throw new Error('Invalid WAV PCM block alignment');
  if (
    !Number.isInteger(channels) ||
    channels < 1 ||
    channels > 32 ||
    !Number.isInteger(frames) ||
    frames < 1 ||
    !Number.isFinite(sampleRate) ||
    sampleRate <= 0
  )
    throw new Error('Invalid source audio dimensions');
  if (!header.estimatedFrames && frames * channels * 4 + 24 > 128 * 1024 * 1024)
    throw new Error('128 MiB decoded-audio project limit reached');
  if (encoding !== 'browser' && frames * channels * Math.ceil(bitDepth / 8) > soundSize)
    throw new Error('Source PCM extent is shorter than declared dimensions');
  return header;
}

async function decodePcm(
  bytes: ArrayBuffer,
  header: NativeAudioHeader,
): Promise<NativeDecodedAudio> {
  const { channels, frames, bitDepth, littleEndian, encoding, sampleRate, dataOffset } = header;
  if (
    encoding === 'browser' ||
    !(encoding === 'float' ? [32, 64] : [8, 16, 24, 32]).includes(bitDepth)
  ) {
    let context: OfflineAudioContext;
    try {
      context = audioContextManager.createOfflineContext(channels, frames, sampleRate);
    } catch (cause) {
      throw new NativeRateDecodeError(sampleRate, cause);
    }
    if (!sampleRatesEqual(context.sampleRate, sampleRate))
      throw new NativeRateDecodeError(
        sampleRate,
        new Error(`Requested ${sampleRate} Hz; context created ${context.sampleRate} Hz`),
      );
    const audio = await context.decodeAudioData(bytes.slice(0));
    return {
      sampleRate: audio.sampleRate,
      channelData: Array.from({ length: audio.numberOfChannels }, (_, c) =>
        audio.getChannelData(c),
      ),
    };
  }
  const view = new DataView(bytes),
    width = bitDepth / 8;
  const channelData = Array.from({ length: channels }, () => new Float32Array(frames));
  for (let ch = 0; ch < channels; ch++)
    for (let frame = 0; frame < frames; frame++) {
      const offset = dataOffset + frame * (header.blockAlign ?? channels * width) + ch * width;
      let sample: number;
      if (encoding === 'float')
        sample =
          bitDepth === 32
            ? view.getFloat32(offset, littleEndian)
            : view.getFloat64(offset, littleEndian);
      else if (bitDepth === 8)
        sample = header.unsigned8
          ? (view.getUint8(offset) - 128) / 128
          : view.getInt8(offset) / 128;
      else if (bitDepth === 16) sample = view.getInt16(offset, littleEndian) / 32768;
      else if (bitDepth === 32) sample = view.getInt32(offset, littleEndian) / 2147483648;
      else {
        const high = view.getUint8(offset + (littleEndian ? 2 : 0));
        const mid = view.getUint8(offset + 1),
          low = view.getUint8(offset + (littleEndian ? 0 : 2));
        let value = (high << 16) | (mid << 8) | low;
        if (value & 0x800000) value -= 0x1000000;
        sample = value / 8388608;
      }
      channelData[ch][frame] = sample;
    }
  return { sampleRate, channelData };
}
/** Unit tests replace only this bytes + parsed-header -> channel-data boundary. */
export const nativeAudioDecoder = { decode: decodePcm };
export class NativeRateDecodeError extends Error {
  readonly sourceRate: number;
  constructor(sourceRate: number, cause: unknown) {
    super(
      `Native-rate import at ${sourceRate} Hz is unavailable. Choose Import resampled or cancel.`,
      { cause },
    );
    this.name = 'NativeRateDecodeError';
    this.sourceRate = sourceRate;
  }
}
export function nativeRateFailure(error: unknown): NativeRateDecodeError | undefined {
  const seen = new Set<unknown>();
  while (error instanceof Error && !seen.has(error)) {
    if (error instanceof NativeRateDecodeError) return error;
    seen.add(error);
    error = error.cause;
  }
}
const resampledBuffers = new WeakSet<AudioBuffer>();
export const wasResampledImport = (audio: AudioBuffer) => resampledBuffers.has(audio);

function assertDecodedAudioBudget(frames: number, channels: number) {
  if (frames * channels * 4 + 24 > 128 * 1024 * 1024)
    throw new Error('128 MiB decoded-audio project limit reached');
}

export async function decodeAudioAtSourceRate(
  bytes: ArrayBuffer,
  header: NativeAudioHeader,
  allowResampled = false,
): Promise<AudioBuffer> {
  try {
    if (header.sampleRate < MINIMUM_SOURCE_SAMPLE_RATE)
      throw new NativeRateDecodeError(
        header.sampleRate,
        new Error('Source rate is below the project audio payload minimum'),
      );
    const decoded = await nativeAudioDecoder.decode(bytes, header);
    if (!sampleRatesEqual(decoded.sampleRate, header.sampleRate))
      throw new NativeRateDecodeError(
        header.sampleRate,
        new Error(`Decoder returned ${decoded.sampleRate} Hz instead of ${header.sampleRate} Hz`),
      );
    if (
      !header.estimatedFrames &&
      (decoded.channelData.length !== header.channels ||
        decoded.channelData.some((c) => c.length !== header.frames))
    )
      throw new NativeRateDecodeError(
        header.sampleRate,
        new Error('Decoder returned unexpected audio dimensions'),
      );
    const channels = decoded.channelData.length;
    const frames = decoded.channelData[0]?.length ?? 0;
    if (
      channels < 1 ||
      channels > 32 ||
      frames < 1 ||
      decoded.channelData.some((c) => c.length !== frames)
    )
      throw new Error('Invalid decoded audio dimensions');
    if (24 + frames * channels * 4 > 128 * 1024 * 1024)
      throw new Error('128 MiB decoded-audio project limit reached');
    let audio: AudioBuffer;
    try {
      audio = new AudioBuffer({
        numberOfChannels: channels,
        length: frames,
        sampleRate: header.sampleRate,
      });
    } catch (cause) {
      throw new NativeRateDecodeError(header.sampleRate, cause);
    }
    if (!sampleRatesEqual(audio.sampleRate, header.sampleRate))
      throw new NativeRateDecodeError(
        header.sampleRate,
        new Error('AudioBuffer cannot preserve the header sample rate'),
      );
    decoded.channelData.forEach((data, ch) => audio.copyToChannel(data, ch));
    return audio;
  } catch (cause) {
    if (!nativeRateFailure(cause) || !allowResampled) throw cause;
    const context = await audioContextManager.getAudioContext();
    if (!header.estimatedFrames)
      assertDecodedAudioBudget(
        Math.ceil((header.frames * context.sampleRate) / header.sampleRate),
        header.channels,
      );
    const audio = await context.decodeAudioData(bytes.slice(0));
    if (!sampleRatesEqual(audio.sampleRate, context.sampleRate) || audio.length < 1)
      throw new Error('Resampled decoder returned an invalid buffer', { cause });
    assertDecodedAudioBudget(audio.length, audio.numberOfChannels);
    resampledBuffers.add(audio);
    return audio;
  }
}

/** Recognized source containers must preserve their header rate, including legacy restores. */
export async function decodeSourceContainer(bytes: ArrayBuffer): Promise<AudioBuffer | undefined> {
  if (bytes.byteLength < 12) return;
  const view = new DataView(bytes);
  if (
    (id(view, 0) === 'RIFF' && id(view, 8) === 'WAVE') ||
    (id(view, 0) === 'FORM' && ['AIFF', 'AIFC'].includes(id(view, 8)))
  ) {
    return decodeAudioAtSourceRate(bytes, parseNativeAudioHeader(bytes));
  }
}
