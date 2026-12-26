// WAV export utilities
// Handles WAV file generation with SMPL chunk support for loop points and root notes

import { copyPcm } from '../audio/processing/pcm';
import { runPcmJob } from '../audio/processing/pcmWorkerClient';
import { convertAudioBufferChannels, resampleAudioBuffer } from './audioBufferConversion';

export interface WavExportOptions {
  rootNote?: number;
  loopStart?: number;
  loopEnd?: number;
  sampleRate?: number; // Target sample rate (11025, 22050, 44100)
  channels?: number; // Target channel count (1 for mono, 2 for stereo)
  signal?: AbortSignal;
}

/**
 * Convert AudioBuffer to WAV file with optional SMPL chunk for metadata
 * @param audioBuffer - The audio buffer to convert
 * @param bitDepth - Bit depth (16 or 24)
 * @param options - Optional metadata for SMPL chunk
 * @returns WAV file as Blob
 */
export async function audioBufferToWav(
  audioBuffer: AudioBuffer,
  bitDepth: number = 16,
  options: WavExportOptions = {},
): Promise<Blob> {
  // Validate bit depth
  if (![8, 12, 16, 24].includes(bitDepth)) {
    throw new Error(`Unsupported bit depth: ${bitDepth}. Supported: 8, 12, 16, 24`);
  }

  // Validate sample rate if provided
  if (options.sampleRate && ![11025, 22050, 44100].includes(options.sampleRate)) {
    throw new Error(
      `Unsupported sample rate: ${options.sampleRate}. Supported: 11025, 22050, 44100`,
    );
  }

  // Validate input audio buffer channels
  if (audioBuffer.numberOfChannels !== 1 && audioBuffer.numberOfChannels !== 2) {
    throw new Error(`Expecting mono or stereo audioBuffer`);
  }

  // Validate channels if provided
  if (options.channels && ![1, 2].includes(options.channels)) {
    throw new Error(
      `Unsupported channel count: ${options.channels}. Supported: 1 (mono), 2 (stereo)`,
    );
  }

  // Convert audio buffer if needed
  let processedBuffer = audioBuffer;

  // Handle sample rate conversion
  if (options.sampleRate && options.sampleRate !== audioBuffer.sampleRate) {
    processedBuffer = await resampleAudioBuffer(audioBuffer, options.sampleRate);
  }

  // Handle channel conversion
  if (options.channels && options.channels !== audioBuffer.numberOfChannels) {
    processedBuffer = convertAudioBufferChannels(processedBuffer, options.channels);
  }

  const { rootNote, loopStart, loopEnd } = options;
  const bytes = await runPcmJob(
    'encode',
    () => ({
      audio: copyPcm(processedBuffer),
      format: 'wav',
      options: { bitDepth, rootNote, loopStart, loopEnd },
    }),
    options.signal,
  );
  return new Blob([bytes], { type: 'audio/wav' });
}
