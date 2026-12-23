// AIFF/AIFC export utilities
// Handles AIFF file generation with proper chunk structure for loop points, root notes, and 32-bit float support
// Based on Apple AIFF-C specification and ConvertWithMoss compatibility

import { copyPcm } from '../audio/processing/pcm';
import { runPcmJob } from '../audio/processing/pcmWorkerClient';
import { convertAudioBufferChannels, resampleAudioBuffer } from './audioBufferConversion';

export interface AiffExportOptions {
  rootNote?: number;
  loopStart?: number;
  loopEnd?: number;
  bitDepth?: number;
  isFloat?: boolean;
  sampleRate?: number; // Target sample rate (11025, 22050, 44100)
  channels?: number; // Target channel count (1 for mono, 2 for stereo)
  signal?: AbortSignal;
}

export type { AiffCompressionType } from '../audio/processing/encodeAiff';

/**
 * Convert AudioBuffer to AIFF file with comprehensive chunk support
 */
export async function audioBufferToAiff(
  audioBuffer: AudioBuffer,
  options: AiffExportOptions = {},
): Promise<Blob> {
  const {
    rootNote,
    loopStart,
    loopEnd,
    bitDepth = 16,
    isFloat = false,
    sampleRate: targetSampleRate,
    channels: targetChannels,
  } = options;

  // Validate bit depth
  const supportedDepths = isFloat ? [32, 64] : [8, 12, 16, 24, 32];
  if (!supportedDepths.includes(bitDepth)) {
    throw new Error(`Unsupported bit depth: ${bitDepth}. Supported: ${supportedDepths.join(', ')}`);
  }

  // Validate sample rate if provided
  if (targetSampleRate && ![11025, 22050, 44100].includes(targetSampleRate)) {
    throw new Error(`Unsupported sample rate: ${targetSampleRate}. Supported: 11025, 22050, 44100`);
  }

  // Validate channels if provided
  if (targetChannels && ![1, 2].includes(targetChannels)) {
    throw new Error(
      `Unsupported channel count: ${targetChannels}. Supported: 1 (mono), 2 (stereo)`,
    );
  }

  // Convert audio buffer if needed
  let processedBuffer = audioBuffer;

  // Handle sample rate conversion
  if (targetSampleRate && targetSampleRate !== audioBuffer.sampleRate) {
    processedBuffer = await resampleAudioBuffer(audioBuffer, targetSampleRate);
  }

  // Handle channel conversion
  if (targetChannels && targetChannels !== audioBuffer.numberOfChannels) {
    processedBuffer = convertAudioBufferChannels(processedBuffer, targetChannels);
  }

  const bytes = await runPcmJob(
    'encode',
    () => ({
      audio: copyPcm(processedBuffer),
      format: 'aiff',
      options: { bitDepth, isFloat, rootNote, loopStart, loopEnd },
    }),
    options.signal,
  );
  return new Blob([bytes], { type: 'audio/aiff' });
}
