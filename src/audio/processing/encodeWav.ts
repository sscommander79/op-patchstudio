import { quantisePcm24Sample, sanitisePcmSample } from '../../utils/pcmQuantisation';
import { normalizeFrameRange } from '../../utils/loopEditing';
import type { PcmAudio } from './pcm';

const MAX_AMPLITUDE = 0x7fff;

export interface WavEncoding {
  bitDepth: number;
  rootNote?: number;
  loopStart?: number;
  loopEnd?: number;
}

/** The sizes of a WAV file: what the encoder allocates and what an estimate counts. */
function wavLayout(frames: number, nChannels: number, options: WavEncoding) {
  // Standard PCM WAV has no packed 12-bit sample representation. The 12-bit
  // option intentionally quantizes the signal to 12 bits inside a 16-bit PCM
  // container, so all container sizes and fmt fields must describe 16-bit PCM.
  const containerBitDepth = options.bitDepth === 12 ? 16 : options.bitDepth;
  const bytesPerSample = containerBitDepth / 8;

  const audioDataSize = frames * nChannels * bytesPerSample;
  const audioDataPadding = audioDataSize & 1;
  const fmtChunkSize = 16;
  const hasLoop = options.loopStart !== undefined && options.loopEnd !== undefined;
  const loop = hasLoop
    ? normalizeFrameRange(frames, { start: options.loopStart, end: options.loopEnd })
    : undefined;
  const smplChunkSize = 36 + (loop ? 24 : 0);

  // Calculate total size - SMPL chunk goes before data chunk
  const hasSmplChunk = options.rootNote !== undefined || loop !== undefined;
  const totalSize =
    4 +
    (8 + fmtChunkSize) +
    (hasSmplChunk ? 8 + smplChunkSize : 0) +
    (8 + audioDataSize + audioDataPadding);
  return {
    containerBitDepth,
    bytesPerSample,
    audioDataSize,
    fmtChunkSize,
    loop,
    smplChunkSize,
    hasSmplChunk,
    totalSize,
    fileSize: 8 + totalSize,
  };
}

/** How many bytes `encodeWav` returns for this much audio. */
export const wavFileSize = (frames: number, nChannels: number, options: WavEncoding): number =>
  wavLayout(frames, nChannels, options).fileSize;

/** Complete WAV file bytes, with an optional SMPL chunk for the root note and loop. */
export function encodeWav(audio: PcmAudio, options: WavEncoding): ArrayBuffer {
  const { bitDepth } = options;
  const nChannels = audio.channels.length;
  const {
    containerBitDepth,
    bytesPerSample,
    audioDataSize,
    fmtChunkSize,
    loop,
    smplChunkSize,
    hasSmplChunk,
    totalSize,
    fileSize,
  } = wavLayout(audio.channels[0].length, nChannels, options);

  // Create buffer
  const arrayBuffer = new ArrayBuffer(fileSize);
  const uint8 = new Uint8Array(arrayBuffer);
  const dataView = new DataView(arrayBuffer);

  let offset = 0;

  // Write RIFF header
  writeString(uint8, offset, 'RIFF');
  offset += 4;
  dataView.setUint32(offset, totalSize, true);
  offset += 4;
  writeString(uint8, offset, 'WAVE');
  offset += 4;

  // Write fmt chunk
  writeString(uint8, offset, 'fmt ');
  offset += 4;
  dataView.setUint32(offset, fmtChunkSize, true);
  offset += 4;
  dataView.setUint16(offset, 1, true);
  offset += 2; // PCM format
  dataView.setUint16(offset, nChannels, true);
  offset += 2;
  dataView.setUint32(offset, audio.sampleRate, true);
  offset += 4;
  dataView.setUint32(offset, audio.sampleRate * nChannels * bytesPerSample, true);
  offset += 4; // byte rate
  dataView.setUint16(offset, nChannels * bytesPerSample, true);
  offset += 2; // block align
  dataView.setUint16(offset, containerBitDepth, true);
  offset += 2;

  // Write SMPL chunk BEFORE data chunk if we have metadata
  if (hasSmplChunk) {
    writeString(uint8, offset, 'smpl');
    offset += 4;
    dataView.setUint32(offset, smplChunkSize, true);
    offset += 4;

    // SMPL chunk data (60 bytes total)
    dataView.setUint32(offset, 0, true);
    offset += 4; // manufacturer
    dataView.setUint32(offset, 0, true);
    offset += 4; // product
    dataView.setUint32(offset, Math.round(1000000000 / audio.sampleRate), true);
    offset += 4; // sample period (nanoseconds)
    dataView.setUint32(offset, options.rootNote ?? 60, true);
    offset += 4; // MIDI unity note
    dataView.setUint32(offset, 0, true);
    offset += 4; // MIDI pitch fraction
    dataView.setUint32(offset, 0, true);
    offset += 4; // SMPTE format
    dataView.setUint32(offset, 0, true);
    offset += 4; // SMPTE offset
    dataView.setUint32(offset, loop ? 1 : 0, true);
    offset += 4; // number of loops
    dataView.setUint32(offset, 0, true);
    offset += 4; // sampler data

    if (loop) {
      // RIFF smpl uses an inclusive end. The app uses [start,end).
      dataView.setUint32(offset, 0, true);
      offset += 4; // cue point ID
      dataView.setUint32(offset, 0, true);
      offset += 4; // type (0 = forward loop)
      dataView.setUint32(offset, loop.start, true);
      offset += 4;
      dataView.setUint32(offset, loop.end - 1, true);
      offset += 4;
      dataView.setUint32(offset, 0, true);
      offset += 4; // fraction
      dataView.setUint32(offset, 0, true);
      offset += 4; // play count
    }
  }

  // Write data chunk
  writeString(uint8, offset, 'data');
  offset += 4;
  dataView.setUint32(offset, audioDataSize, true);
  offset += 4;

  // Write audio data
  if (bitDepth === 8) {
    writeAudioData8(uint8, audio, offset);
  } else if (bitDepth === 12) {
    writeAudioData12(uint8, audio, offset);
  } else if (bitDepth === 16) {
    writeAudioData16(uint8, audio, offset);
  } else if (bitDepth === 24) {
    writeAudioData24(uint8, audio, offset);
  } else {
    throw new Error(`Unsupported bit depth: ${bitDepth}`);
  }

  return arrayBuffer;
}

/**
 * Helper function to write strings to Uint8Array
 */
function writeString(uint8: Uint8Array, offset: number, str: string): void {
  for (let i = 0; i < str.length; i++) {
    uint8[offset + i] = str.charCodeAt(i);
  }
}

/**
 * Write 16-bit audio data to Uint8Array
 */
function writeAudioData16(uint8: Uint8Array, audio: PcmAudio, offset: number): void {
  const int16 = new Int16Array(uint8.buffer, offset);
  const buffers = audio.channels;
  const channels = buffers.length;
  const length = buffers[0].length;

  for (let i = 0, index = 0; i < length; i++) {
    for (let ch = 0; ch < channels; ch++) {
      const sample = sanitisePcmSample(buffers[ch][i]);
      int16[index++] = Math.round(sample * MAX_AMPLITUDE);
    }
  }
}

/**
 * Write 8-bit audio data to Uint8Array
 */
function writeAudioData8(uint8: Uint8Array, audio: PcmAudio, offset: number): void {
  const buffers = audio.channels;
  const channels = buffers.length;
  const length = buffers[0].length;
  const maxAmplitude = 0x7f; // 8-bit max (signed)

  let byteIndex = offset;
  for (let i = 0; i < length; i++) {
    for (let ch = 0; ch < channels; ch++) {
      const sample = sanitisePcmSample(buffers[ch][i]);
      const intSample = Math.round(sample * maxAmplitude);

      // Convert to unsigned 8-bit (0-255) for WAV format
      const unsignedSample = intSample + 128;
      uint8[byteIndex++] = Math.max(0, Math.min(255, unsignedSample));
    }
  }
}

/**
 * Write 12-bit audio data to Uint8Array
 * Note: 12-bit audio is stored as 16-bit with the 4 least significant bits set to 0
 */
function writeAudioData12(uint8: Uint8Array, audio: PcmAudio, offset: number): void {
  const int16 = new Int16Array(uint8.buffer, offset);
  const buffers = audio.channels;
  const channels = buffers.length;
  const length = buffers[0].length;
  const maxAmplitude = 0x7ff; // 12-bit max (signed)

  for (let i = 0, index = 0; i < length; i++) {
    for (let ch = 0; ch < channels; ch++) {
      const sample = sanitisePcmSample(buffers[ch][i]);
      const intSample = Math.round(sample * maxAmplitude);

      // Store as 16-bit with 4 LSBs set to 0 (effectively 12-bit)
      int16[index++] = intSample << 4;
    }
  }
}

/**
 * Write 24-bit audio data to Uint8Array
 */
function writeAudioData24(uint8: Uint8Array, audio: PcmAudio, offset: number): void {
  const { channels } = audio;
  let byteIndex = offset;
  for (let i = 0; i < channels[0].length; i++) {
    for (const channel of channels) {
      const value = quantisePcm24Sample(channel[i]);
      uint8[byteIndex++] = value & 0xff;
      uint8[byteIndex++] = (value >> 8) & 0xff;
      uint8[byteIndex++] = (value >> 16) & 0xff;
    }
  }
}
