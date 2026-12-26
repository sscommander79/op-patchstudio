// Audio processing utilities migrated from legacy/lib/audio_tools.js
// Enhanced with TypeScript types and improved functionality

import { decodeAudioAtSourceRate, parseNativeAudioHeader } from './nativeAudioDecoder';
import { parseWavHeader, type WavHeader } from './wavHeader';
import { sanitiseAudioBuffer } from './audioBufferSanitisation';
import { audioContextManager } from './audioContext';
import { AUDIO_CONSTANTS } from './constants';
import type { FilenameSeparator } from './constants';
import { audioBufferToWav } from './wavExport';
import { convertedFrameCount } from './exportPlanning';
import {
  normalizeSampleAndLoop,
  normalizeSecondRanges,
  type FrameRange,
  type NormalizedSampleAndLoop,
} from './loopEditing';
import { copyPcm, toAudioBuffer } from '../audio/processing/pcm';
import { runPcmJob } from '../audio/processing/pcmWorkerClient';

export { parseWavHeader } from './wavHeader';
export { convertedFrameCount } from './exportPlanning';
export { downmixStereoToMono } from './audioBufferConversion';

// Constants preserved from legacy for compatibility
const HEADER_LENGTH = 44;
const PATCH_SIZE_LIMIT = 8 * 1024 * 1024; // 8mb limit for OP-XY

// Audio processing constants
// WAV format structures

interface SmplChunk {
  midiNote: number;
  loopStart: number;
  loopEnd: number;
  hasLoopData: boolean;
  /** Whether both ends of that loop are really in the file. */
  bringsLoop?: boolean;
}

interface WavMetadata extends Omit<WavHeader, 'containerBitDepth'>, SmplChunk {
  audioBuffer: AudioBuffer;
  duration: number;
  fileSize: number;
}

// Enhanced WAV metadata parsing with SMPL chunk support
export async function readWavMetadata(
  file: File,
  mapping: 'C3' | 'C4' = 'C3',
  allowResampled = false,
  signal?: AbortSignal,
): Promise<WavMetadata> {
  try {
    const arrayBuffer = await file.arrayBuffer();
    return await readWavMetadataFromArrayBuffer(
      arrayBuffer,
      file.name,
      file.size,
      mapping,
      allowResampled,
      signal,
    );
  } catch (error) {
    throw new Error(
      `Failed to read WAV metadata: ${error instanceof Error ? error.message : 'Unknown error'}`,
      { cause: error },
    );
  }
}

// Overloaded version that accepts ArrayBuffer directly (for session restoration)
export async function readWavMetadataFromArrayBuffer(
  arrayBuffer: ArrayBuffer,
  filename: string,
  fileSize: number,
  mapping: 'C3' | 'C4' = 'C3',
  allowResampled = false,
  signal?: AbortSignal,
): Promise<WavMetadata> {
  try {
    // Parse all metadata before decodeAudioData, which may detach its input.
    const dataView = new DataView(arrayBuffer);

    // Parse WAV header
    const header = parseWavHeader(dataView);
    const native = parseNativeAudioHeader(arrayBuffer);

    const smplData = parseSmplChunk(
      dataView,
      header.sampleRate,
      // The frames that the decoder makes. Of a compressed file it knows them only afterwards.
      native.estimatedFrames
        ? header.dataLength /
            Math.max(1, header.channels * header.sampleRate * (header.containerBitDepth / 8))
        : native.frames / header.sampleRate,
      filename,
      mapping,
    );

    const audioBuffer = await decodeAudioAtSourceRate(arrayBuffer, native, allowResampled, signal);

    // Calculate duration from decoded audio buffer
    const duration = audioBuffer.duration;
    const { hasLoopData, loopStart, loopEnd } = smplData;

    return {
      format: header.format,
      isFloat: header.isFloat,
      sampleRate: header.sampleRate,
      bitDepth: header.bitDepth,
      channels: header.channels,
      dataLength: header.dataLength,
      duration,
      audioBuffer,
      midiNote: smplData.midiNote,
      loopStart,
      loopEnd,
      hasLoopData,
      // Only now it is known how many frames a compressed file really has.
      bringsLoop: native.estimatedFrames
        ? hasLoopData &&
          loopStart < loopEnd &&
          Math.round(loopEnd * header.sampleRate) <= Math.round(duration * header.sampleRate)
        : smplData.bringsLoop,
      fileSize,
    };
  } catch (error) {
    throw new Error(
      `Failed to read WAV metadata: ${error instanceof Error ? error.message : 'Unknown error'}`,
      { cause: error },
    );
  }
}

// Parse SMPL chunk for loop data and MIDI note information
function parseSmplChunk(
  dataView: DataView,
  sampleRate: number,
  duration: number,
  filename: string,
  mapping: 'C3' | 'C4' = 'C3',
): SmplChunk {
  let offset = 12;

  // Default values - use duration-based defaults like legacy code
  let midiNote = -1;
  let loopStart = duration * 0.1; // 10% into the sample
  let loopEnd = duration * 0.9; // 90% into the sample
  let hasLoopData = false;
  let bringsLoop = false;

  // Search for SMPL chunk
  while (offset < dataView.byteLength - 8) {
    const chunkId = String.fromCharCode(
      dataView.getUint8(offset),
      dataView.getUint8(offset + 1),
      dataView.getUint8(offset + 2),
      dataView.getUint8(offset + 3),
    );
    const chunkSize = dataView.getUint32(offset + 4, true);

    if (chunkId === 'smpl') {
      // Parse SMPL chunk
      const smplOffset = offset + 8;
      // Where the chunk or the file ends. What comes after it is something else.
      const held = Math.min(chunkSize, dataView.byteLength - smplOffset);

      // MIDI unity note (offset 12) - according to WAV file specification
      if (held >= 12 + 4) {
        midiNote = dataView.getUint32(smplOffset + 12, true);
      }

      // Number of loops (offset 28)
      if (held >= 28 + 4) {
        const numLoops = dataView.getUint32(smplOffset + 28, true);

        // The chunk has to hold all of the loop.
        if (numLoops > 0 && held >= 36 + 24) {
          // First loop descriptor starts at offset 36
          const loopOffset = smplOffset + 36;
          const loopStartFrames = dataView.getUint32(loopOffset + 8, true);
          const loopEndFrames = dataView.getUint32(loopOffset + 12, true);

          // Convert frames to seconds
          loopStart = loopStartFrames / sampleRate;
          // RIFF smpl stores the final frame inclusively; app ranges are [start,end).
          loopEnd = (loopEndFrames + 1) / sampleRate;
          hasLoopData = true;
          // One frame is a loop too, since the end is in it.
          bringsLoop =
            loopStartFrames <= loopEndFrames && loopEndFrames < Math.round(duration * sampleRate);
        }
      }
      break;
    }

    offset += 8 + chunkSize + (chunkSize % 2); // Account for padding to even boundary
  }

  // Fallback: parse root note from filename if not found in SMPL chunk
  if (midiNote < 0) {
    try {
      const parsed = parseFilename(filename, mapping);
      if (parsed && parsed.length > 1) {
        midiNote = parsed[1];
      }
    } catch {
      // ignore filename parsing errors
    }
  }

  return {
    midiNote,
    loopStart,
    loopEnd,
    hasLoopData,
    bringsLoop,
  };
}

// Enhanced audio format conversion
export interface ConversionOptions {
  sampleRate?: number;
  bitDepth?: number;
  channels?: number;
  normalize?: boolean;
  normalizeLevel?: number; // dBFS
  gain?: number; // dBFS
  cutAtLoopEnd?: boolean;
  loopEnd?: number; // Sample position to trim at (if cutAtLoopEnd is true)
  applyLimiter?: boolean; // Apply limiter to prevent clipping
  sampleName?: string; // For logging purposes
  signal?: AbortSignal;
}

/**
 * Normalize an AudioBuffer to a target level in dBFS using peak normalization
 * @param audioBuffer - The audio buffer to normalize
 * @param targetLevelDB - Target level in dBFS (default: -0.1)
 * @returns The normalized audio buffer
 */
export async function normalizeAudioBuffer(
  audioBuffer: AudioBuffer,
  targetLevelDB: number = 0.0,
): Promise<AudioBuffer> {
  audioBuffer = sanitiseAudioBuffer(audioBuffer);
  const normalizeGain = calculatePeakNormalizationGain(audioBuffer, targetLevelDB);

  // Create a new audio buffer with the same properties
  const audioContext = await audioContextManager.getAudioContext();
  const normalizedBuffer = audioContext.createBuffer(
    audioBuffer.numberOfChannels,
    audioBuffer.length,
    audioBuffer.sampleRate,
  );

  // Apply the gain to all channels
  for (let ch = 0; ch < audioBuffer.numberOfChannels; ch++) {
    const inputChannel = audioBuffer.getChannelData(ch);
    const outputChannel = normalizedBuffer.getChannelData(ch);

    for (let i = 0; i < inputChannel.length; i++) {
      outputChannel[i] = inputChannel[i] * normalizeGain;
    }
  }

  return normalizedBuffer;
}

/**
 * Calculate peak normalization gain factor for an AudioBuffer
 * @param audioBuffer - The audio buffer to analyze
 * @param targetLevelDB - Target level in dBFS (default: 0.0)
 * @returns The gain factor to apply, or 1.0 if no normalization needed
 */
export function calculatePeakNormalizationGain(
  audioBuffer: AudioBuffer,
  targetLevelDB: number = 0.0,
): number {
  // Find maximum amplitude across all channels
  let maxAmplitude = 0;
  for (let ch = 0; ch < audioBuffer.numberOfChannels; ch++) {
    const channelData = audioBuffer.getChannelData(ch);
    for (let i = 0; i < channelData.length; i++) {
      const amplitude = Math.abs(channelData[i]);
      if (amplitude > maxAmplitude) {
        maxAmplitude = amplitude;
      }
    }
  }
  return peakNormalizationGain(maxAmplitude, targetLevelDB);
}

/** Silence keeps its level. */
function peakNormalizationGain(maxAmplitude: number, targetLevelDB: number): number {
  return maxAmplitude === 0 ? 1.0 : Math.pow(10, targetLevelDB / 20) / maxAmplitude;
}

/**
 * Create a limiter for audio processing
 * @param audioContext - The audio context (can be AudioContext or OfflineAudioContext)
 * @param threshold - Threshold in dBFS (default: -0.1dBFS for safety)
 * @returns A configured DynamicsCompressor node
 */
export function createLimiter(
  audioContext: BaseAudioContext,
  threshold: number = -0.1,
): DynamicsCompressorNode {
  const limiter = audioContext.createDynamicsCompressor();

  // Professional limiter settings
  limiter.threshold.setValueAtTime(threshold, audioContext.currentTime); // Configurable threshold
  limiter.knee.setValueAtTime(0, audioContext.currentTime); // Hard knee
  limiter.ratio.setValueAtTime(20, audioContext.currentTime); // 20:1 ratio
  limiter.attack.setValueAtTime(0.001, audioContext.currentTime); // 1ms attack
  limiter.release.setValueAtTime(0.01, audioContext.currentTime); // 10ms release

  return limiter;
}

/**
 * Apply limiter to audio buffer
 * @param audioBuffer - The audio buffer to process
 * @param threshold - Threshold in dBFS (default: -0.1dBFS for safety)
 * @returns The limited audio buffer
 */
export async function applyLimiter(
  audioBuffer: AudioBuffer,
  threshold: number = -0.1,
): Promise<AudioBuffer> {
  // Create offline context for processing
  const offlineContext = audioContextManager.createOfflineContext(
    audioBuffer.numberOfChannels,
    audioBuffer.length,
    audioBuffer.sampleRate,
  );

  // Create limiter from the offline context
  const limiter = createLimiter(offlineContext, threshold);

  // Create buffer source
  const source = offlineContext.createBufferSource();
  source.buffer = audioBuffer;

  // Connect: source → limiter → destination
  source.connect(limiter);
  limiter.connect(offlineContext.destination);

  source.start(0);

  return await offlineContext.startRendering();
}

/** Frames to keep when cutting just after the loop end, or undefined when nothing is cut. */
function loopEndCutPoint(length: number, loopEnd: number): number | undefined {
  const cutPoint = loopEnd + AUDIO_CONSTANTS.LOOP_END_PADDING;
  return loopEnd <= 0 || cutPoint >= length ? undefined : cutPoint;
}

/**
 * Trim audio at loop end position
 * @param audioBuffer - The audio buffer to trim
 * @param loopEnd - The loop end position in samples
 * @returns The trimmed audio buffer
 */
export async function cutAudioAtLoopEnd(
  audioBuffer: AudioBuffer,
  loopEnd: number,
): Promise<AudioBuffer> {
  const cutPoint = loopEndCutPoint(audioBuffer.length, loopEnd);
  if (cutPoint === undefined) return audioBuffer;

  // Create a new audio buffer with the cut length
  const audioContext = await audioContextManager.getAudioContext();
  const cutBuffer = audioContext.createBuffer(
    audioBuffer.numberOfChannels,
    cutPoint,
    audioBuffer.sampleRate,
  );

  // Copy the audio data up to the cut point
  for (let ch = 0; ch < audioBuffer.numberOfChannels; ch++) {
    const inputChannel = audioBuffer.getChannelData(ch);
    const outputChannel = cutBuffer.getChannelData(ch);

    for (let i = 0; i < cutPoint; i++) {
      outputChannel[i] = inputChannel[i];
    }
  }

  return cutBuffer;
}

export async function convertAudioFormat(
  audioBuffer: AudioBuffer,
  options: ConversionOptions = {},
): Promise<AudioBuffer> {
  const targetSampleRate = options.sampleRate || audioBuffer.sampleRate;
  const targetChannels = options.channels || audioBuffer.numberOfChannels;
  const normalize = options.normalize || false;
  const normalizeLevel = options.normalizeLevel ?? 0.0; // Default to 0.0 dBFS (will be overridden by specific tool constants)
  const gain = options.gain || 0;
  const shouldApplyLimiter = options.applyLimiter !== undefined ? options.applyLimiter : false;

  // Cut first so the duration is right, then mix down explicitly: Web Audio sums multiple
  // connections into one input, which would double equal stereo channels. Normalization
  // therefore measures the signal that will actually be exported.
  const frames =
    options.cutAtLoopEnd && options.loopEnd
      ? loopEndCutPoint(audioBuffer.length, options.loopEnd)
      : undefined;
  const conditioned = await runPcmJob(
    'condition',
    () => ({
      audio: copyPcm(audioBuffer),
      options: { frames, mono: targetChannels === 1, measurePeak: normalize },
    }),
    options.signal,
  );
  options.signal?.throwIfAborted();
  const processedBuffer = conditioned.audio ? toAudioBuffer(conditioned.audio) : audioBuffer;

  // Create offline context for conversion with correct duration
  const offlineContext = audioContextManager.createOfflineContext(
    targetChannels,
    convertedFrameCount(processedBuffer.length, processedBuffer.sampleRate, targetSampleRate),
    targetSampleRate,
  );

  // Create buffer source
  const source = offlineContext.createBufferSource();
  source.buffer = processedBuffer;

  // Create gain node for normalization and gain
  const gainNode = offlineContext.createGain();
  let gainValue = 1;

  // Apply gain
  if (gain !== 0) {
    gainValue *= Math.pow(10, gain / 20);
  }

  // Apply normalization if enabled
  if (normalize) {
    gainValue *= peakNormalizationGain(conditioned.peak, normalizeLevel);
  }

  gainNode.gain.value = gainValue;

  // Handle channel conversion
  if (targetChannels !== processedBuffer.numberOfChannels) {
    // Add channel splitter/merger for channel conversion
    const splitter = offlineContext.createChannelSplitter(processedBuffer.numberOfChannels);
    const merger = offlineContext.createChannelMerger(targetChannels);

    source.connect(splitter);

    // Connect channels based on conversion type
    if (targetChannels === 2 && processedBuffer.numberOfChannels === 1) {
      // Mono to stereo: duplicate mono channel through gain node
      splitter.connect(gainNode, 0, 0);
      gainNode.connect(merger, 0, 0);
      gainNode.connect(merger, 0, 1);
    } else {
      // Direct channel mapping - create separate gain nodes for each channel
      const numChannels = Math.min(targetChannels, processedBuffer.numberOfChannels);
      const gainNodes: GainNode[] = [];

      for (let i = 0; i < numChannels; i++) {
        const channelGainNode = offlineContext.createGain();
        channelGainNode.gain.value = gainValue;
        gainNodes.push(channelGainNode);

        // Connect splitter output to gain node input
        splitter.connect(channelGainNode, i, 0);
        // Connect gain node output to merger input
        channelGainNode.connect(merger, 0, i);
      }
    }

    merger.connect(offlineContext.destination);
  } else {
    source.connect(gainNode);
    gainNode.connect(offlineContext.destination);
  }

  source.start(0);

  let result = await offlineContext.startRendering();
  options.signal?.throwIfAborted();

  // Apply limiter if enabled
  if (shouldApplyLimiter) {
    // Set limiter threshold based on normalization target
    // Add small headroom (0.1dB) to prevent limiting normalized audio
    // Ensure threshold is never positive to prevent clipping
    const limiterThreshold = normalize ? Math.min(normalizeLevel + 0.1, 0.0) : 0.0;
    result = await applyLimiter(result, limiterThreshold);
  }

  return result;
}

// Calculate preset size with accurate conversion estimation
export async function calculatePatchSize(
  audioBuffers: AudioBuffer[],
  options: ConversionOptions = {},
): Promise<number> {
  let totalSize = 0;

  for (const buffer of audioBuffers) {
    if (!buffer) continue;

    const targetSampleRate = options.sampleRate || buffer.sampleRate;
    const targetChannels = options.channels || buffer.numberOfChannels;
    const targetBitDepth = options.bitDepth || 16;

    // Calculate samples after conversion
    const samples = convertedFrameCount(buffer.length, buffer.sampleRate, targetSampleRate);
    const bytesPerSample = targetBitDepth === 12 ? 2 : Math.ceil(targetBitDepth / 8);

    // WAV file size = header + (samples * channels * bytes per sample)
    const fileSize = HEADER_LENGTH + samples * targetChannels * bytesPerSample;
    totalSize += fileSize;
  }

  return totalSize;
}

// Find nearest zero crossing for clean sample trimming
export function findNearestZeroCrossing(
  audioBuffer: AudioBuffer,
  framePosition: number,
  direction: 'forward' | 'backward' | 'both' = 'both',
  maxDistance: number = 1000,
  bounds?: { min?: number; max?: number },
): number {
  const channelData = audioBuffer.getChannelData(0);
  const length = channelData.length;

  // Clamp position to valid range
  framePosition = Math.max(0, Math.min(framePosition, length - 1));

  let bestPosition = framePosition;
  let minAmplitude = Math.abs(channelData[framePosition]);

  const searchStart =
    direction === 'forward' ? framePosition : Math.max(0, framePosition - maxDistance);
  const searchEnd =
    direction === 'backward' ? framePosition : Math.min(length - 1, framePosition + maxDistance);

  // Apply bounds if provided
  const boundedSearchStart =
    bounds?.min !== undefined ? Math.max(searchStart, bounds.min) : searchStart;
  const boundedSearchEnd = bounds?.max !== undefined ? Math.min(searchEnd, bounds.max) : searchEnd;

  for (let i = boundedSearchStart; i <= boundedSearchEnd; i++) {
    const amplitude = Math.abs(channelData[i]);
    if (amplitude < minAmplitude) {
      minAmplitude = amplitude;
      bestPosition = i;

      // If we found a true zero crossing, return immediately
      if (amplitude < AUDIO_CONSTANTS.ZERO_CROSSING_THRESHOLD) {
        break;
      }
    }
  }

  return bestPosition;
}

/** How far from a marker a zero crossing is looked for, in frames. */
const ZERO_CROSSING_REACH = 500;

// Apply zero-crossing detection to sample markers
export function applyZeroCrossingToMarkers(
  audioBuffer: AudioBuffer,
  inPoint: number,
  outPoint: number,
  loopStart?: number,
  loopEnd?: number,
  maxSearchDistance: number = ZERO_CROSSING_REACH,
): {
  inPoint: number;
  outPoint: number;
  loopStart?: number;
  loopEnd?: number;
  adjustments: { marker: string; original: number; adjusted: number }[];
} {
  const adjustments: { marker: string; original: number; adjusted: number }[] = [];

  // Convert time-based positions to frame positions
  const inFrame = Math.floor(inPoint * audioBuffer.sampleRate);
  const outFrame = Math.floor(outPoint * audioBuffer.sampleRate);

  // Apply zero-crossing detection to in point (search forward)
  const adjustedInFrame = findNearestZeroCrossing(
    audioBuffer,
    inFrame,
    'forward',
    maxSearchDistance,
  );
  if (adjustedInFrame !== inFrame) {
    adjustments.push({
      marker: 'inPoint',
      original: inFrame,
      adjusted: adjustedInFrame,
    });
  }

  // Apply zero-crossing detection to out point (search backward)
  const adjustedOutFrame = findNearestZeroCrossing(
    audioBuffer,
    outFrame,
    'backward',
    maxSearchDistance,
  );
  if (adjustedOutFrame !== outFrame) {
    adjustments.push({
      marker: 'outPoint',
      original: outFrame,
      adjusted: adjustedOutFrame,
    });
  }

  // Apply zero-crossing detection to loop points if they exist
  let adjustedLoopStart: number | undefined;
  let adjustedLoopEnd: number | undefined;

  if (loopStart !== undefined) {
    const loopStartFrame = Math.floor(loopStart * audioBuffer.sampleRate);
    const inFrame = Math.floor(inPoint * audioBuffer.sampleRate);
    const outFrame = Math.floor(outPoint * audioBuffer.sampleRate);

    // Find zero crossing within the in/out point bounds
    adjustedLoopStart = findNearestZeroCrossing(
      audioBuffer,
      loopStartFrame,
      'both',
      maxSearchDistance,
      { min: inFrame, max: outFrame },
    );

    if (adjustedLoopStart !== loopStartFrame) {
      adjustments.push({
        marker: 'loopStart',
        original: loopStartFrame,
        adjusted: adjustedLoopStart,
      });
    }
  }

  if (loopEnd !== undefined) {
    const loopEndFrame = Math.floor(loopEnd * audioBuffer.sampleRate);
    const inFrame = Math.floor(inPoint * audioBuffer.sampleRate);
    const outFrame = Math.floor(outPoint * audioBuffer.sampleRate);

    // Find zero crossing within the in/out point bounds
    adjustedLoopEnd = findNearestZeroCrossing(
      audioBuffer,
      loopEndFrame,
      'both',
      maxSearchDistance,
      { min: inFrame, max: outFrame },
    );

    if (adjustedLoopEnd !== loopEndFrame) {
      adjustments.push({
        marker: 'loopEnd',
        original: loopEndFrame,
        adjusted: adjustedLoopEnd,
      });
    }
  }

  // Convert frame positions back to time
  const result = {
    inPoint: adjustedInFrame / audioBuffer.sampleRate,
    outPoint: adjustedOutFrame / audioBuffer.sampleRate,
    loopStart:
      adjustedLoopStart !== undefined ? adjustedLoopStart / audioBuffer.sampleRate : undefined,
    loopEnd: adjustedLoopEnd !== undefined ? adjustedLoopEnd / audioBuffer.sampleRate : undefined,
    adjustments,
  };

  return result;
}

/**
 * Moves the present markers of a sound to zero crossings near them. The sound only gets shorter,
 * never empty, and the loop stays inside it. A marker of a trimmed sound that is on a crossing
 * stays there, so that doing this again does not cut more.
 */
export function snapMarkersToZeroCrossings(
  audioBuffer: AudioBuffer,
  markers: { inPoint: number; outPoint: number; loopStart?: number; loopEnd?: number },
): NormalizedSampleAndLoop {
  const { length, sampleRate } = audioBuffer;
  const data = audioBuffer.getChannelData(0);
  const before = normalizeSecondRanges(
    length,
    sampleRate,
    { start: markers.inPoint, end: markers.outPoint },
    { start: markers.loopStart, end: markers.loopEnd },
  );
  const trimmed = before.sample.start > 0 || before.sample.end < length;
  if (!trimmed) {
    // As it has always been for a sound without a trim, unless its ends would meet.
    const { loopStart, loopEnd } = markers;
    const whole = applyZeroCrossingToMarkers(
      audioBuffer,
      0,
      audioBuffer.duration,
      loopStart,
      loopEnd,
    );
    const toRange = (start: number, end: number): FrameRange => ({
      start: Math.round(start * sampleRate),
      end: Math.round(end * sampleRate),
    });
    const sample = toRange(whole.inPoint, whole.outPoint);
    const loop = toRange(whole.loopStart ?? 0, whole.loopEnd ?? 0);
    if (sample.end > sample.start)
      return normalizeSampleAndLoop(length, sample, loop.end > loop.start ? loop : before.loop);
  }
  const snap = (
    frame: number,
    direction: 'forward' | 'backward' | 'both',
    distance: number,
    within?: FrameRange,
  ) =>
    trimmed && Math.abs(data[Math.min(frame, length - 1)]) < AUDIO_CONSTANTS.ZERO_CROSSING_THRESHOLD
      ? frame
      : findNearestZeroCrossing(
          audioBuffer,
          frame,
          direction,
          distance,
          within && { min: within.start, max: within.end },
        );
  const snapSample = (distance: number): FrameRange => ({
    start: snap(before.sample.start, 'forward', distance),
    end: snap(before.sample.end, 'backward', distance),
  });
  // In a short sound each end keeps to its own half, or the two could meet.
  const half = Math.floor((before.sample.end - before.sample.start - 1) / 2);
  let sample = snapSample(trimmed ? Math.min(ZERO_CROSSING_REACH, half) : ZERO_CROSSING_REACH);
  if (sample.end <= sample.start) sample = snapSample(Math.min(ZERO_CROSSING_REACH, half));
  const within = trimmed ? sample : before.sample;
  const loop = {
    start: snap(before.loop.start, 'both', ZERO_CROSSING_REACH, within),
    end: snap(before.loop.end, 'both', ZERO_CROSSING_REACH, within),
  };
  return normalizeSampleAndLoop(length, sample, loop.end > loop.start ? loop : before.loop);
}

// Enhanced resample audio with better quality
export async function resampleAudio(file: File, targetSampleRate: number): Promise<Blob> {
  try {
    const { readAudioMetadata } = await import('./audioFormats');
    const { audioBuffer } = await readAudioMetadata(file);
    if (audioBuffer.sampleRate === targetSampleRate) return audioBufferToWav(audioBuffer);
    const converted = await convertAudioFormat(audioBuffer, { sampleRate: targetSampleRate });
    return await audioBufferToWav(converted);
  } catch (error) {
    console.error('Error during audio resampling:', error);
    throw error;
  }
}

// Existing functions preserved for compatibility
export function sanitizeName(name: string): string {
  return name.replace(/[^a-zA-Z0-9 #\-().]+/g, '');
}

/**
 * Check if a preset name contains only valid characters for OP-XY/OP-1 devices
 * @param name - The preset name to validate
 * @returns true if the name contains only valid characters, false otherwise
 */
export function isValidPresetName(name: string): boolean {
  return /^[a-zA-Z0-9 #\-().]*$/.test(name);
}

/**
 * Get invalid characters from a preset name
 * @param name - The preset name to check
 * @returns Array of invalid characters found in the name
 */
export function getInvalidPresetNameChars(name: string): string[] {
  const invalidChars = name.match(/[^a-zA-Z0-9 #\-().]/g);
  return invalidChars ? [...new Set(invalidChars)] : [];
}

export function parseFilename(filename: string, mapping: 'C3' | 'C4' = 'C3'): [string, number] {
  const nameWithoutExt = filename.replace(/\.[^/.]+$/, '');

  // Look for the first occurrence of either:
  // - A note name (C4, D#5, etc.)
  // - A number (024, 073, etc.)
  // This handles formats like "Ariels Room-024-073.wav" where 024 is the note, 073 is velocity
  // The regex captures everything before the first number/note pattern
  const match = nameWithoutExt.match(/^(.*?)[\s-]*([A-G](?:b|#)?\d|\d{1,3})/i);
  if (!match) {
    throw new Error(`Filename '${filename}' does not match the expected pattern.`);
  }
  const baseName = sanitizeName(match[1]);
  const noteOrNumber = match[2];

  if (/^[A-G](?:b|#)?\d$/i.test(noteOrNumber)) {
    return [baseName, noteStringToMidiValue(noteOrNumber, mapping)];
  }
  return [baseName, parseInt(noteOrNumber, 10)];
}

export const NOTE_OFFSET = [33, 35, 24, 26, 28, 29, 31];
export const NOTE_NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];

export function midiNoteToString(value: number, mapping: 'C3' | 'C4' = 'C3'): string {
  if (value < 0 || value > 127) return '';
  const noteNumber = value % 12;
  // C3=60: octave = Math.floor(value / 12) - 2
  // C4=60: octave = Math.floor(value / 12) - 1
  const octave = mapping === 'C3' ? Math.floor(value / 12) - 2 : Math.floor(value / 12) - 1;
  return `${NOTE_NAMES[noteNumber]}${octave}`;
}

const NOTE_NAME_TO_SEMITONE: Record<string, number> = {
  C: 0,
  'C#': 1,
  Db: 1,
  D: 2,
  'D#': 3,
  Eb: 3,
  E: 4,
  F: 5,
  'F#': 6,
  Gb: 6,
  G: 7,
  'G#': 8,
  Ab: 8,
  A: 9,
  'A#': 10,
  Bb: 10,
  B: 11,
};

export function noteStringToMidiValue(note: string, mapping: 'C3' | 'C4' = 'C3'): number {
  const match = note.match(/^([A-Ga-g])([#b]?)(-?\d+)$/);
  if (!match) throw new Error('Bad note format');
  const [, letter, accidental, octaveStr] = match;
  const base = letter.toUpperCase() + (accidental || '');
  const semitone = NOTE_NAME_TO_SEMITONE[base];
  if (semitone === undefined) throw new Error('Bad note');
  const octave = parseInt(octaveStr, 10);
  // C3=60: (octave + 2) * 12 + semitone
  // C4=60: (octave + 1) * 12 + semitone
  return (mapping === 'C3' ? (octave + 2) * 12 : (octave + 1) * 12) + semitone;
}

// Enhanced base template objects for OP-XY patches
export const baseMultisampleJson = {
  envelope: {
    amp: { attack: 0, decay: 0, release: 32767, sustain: 32767 },
    filter: { attack: 0, decay: 0, release: 0, sustain: 32767 },
  },
  fx: {
    active: false,
    params: [0, 0, 0, 0, 0, 0, 0, 0],
    type: 'svf',
  },
  lfo: {
    active: false,
    params: [0, 0, 0, 0, 0, 0, 0, 0],
    type: 'element',
  },
  octave: 0,
  platform: 'OP-XY',
  regions: [],
  type: 'multisampler',
  version: 4,
};

export const baseDrumJson = {
  engine: {
    bendrange: 8191,
    highpass: 0,
    modulation: {
      aftertouch: { amount: 16383, target: 0 },
    },
    playmode: 'poly',
    transpose: 0,
    'velocity.sensitivity': 4915, // ~15% of 32767
    volume: 26214, // ~80% of 32767
    width: 0, // 0% stereo width
  },
  platform: 'OP-XY',
  type: 'drum',
  version: 4,
};

// Utility functions
export function formatFileSize(bytes: number): string {
  if (bytes === 0) return '0 mb';
  if (bytes < 1024) return bytes + ' b';
  if (bytes < 1048576) return (bytes / 1024).toFixed(1) + ' kb';
  return (bytes / 1048576).toFixed(1) + ' mb';
}

export function isPatchSizeValid(sizeBytes: number): boolean {
  return sizeBytes <= PATCH_SIZE_LIMIT;
}

export function getPatchSizeWarning(sizeBytes: number): string | null {
  const percentage = (sizeBytes / PATCH_SIZE_LIMIT) * 100;

  if (percentage >= 95) {
    return 'Preset size too large - reduce sample rate, bit depth, or convert to mono';
  } else if (percentage >= 75) {
    return 'Approaching size limit - consider optimizing samples';
  }

  return null;
}

/**
 * Generate a new filename based on preset name and sample type
 * @param presetName - The preset name to use as base
 * @param separator - The separator to use between parts (' ' or '-')
 * @param type - The type of sample ('drum' or 'multisample')
 * @param index - The sample index (for drum) or note (for multisample)
 * @param originalName - The original filename (for extension)
 * @param mapping - The MIDI note mapping convention ('C3' or 'C4')
 * @param extension - The file extension to use (defaults to 'wav')
 * @returns The new filename
 */
export function generateFilename(
  presetName: string,
  separator: FilenameSeparator,
  type: 'drum' | 'multisample',
  index: number,
  _originalName: string,
  mapping: 'C3' | 'C4' = 'C3',
  extension: string = 'wav',
): string {
  // Normalize separators in preset name and trim leading/trailing separators
  const normalizedPresetName = presetName
    .replace(/[ _-]+/g, separator)
    .replace(/^[ _-]+|[ _-]+$/g, '');

  // Sanitize preset name - remove invalid characters but keep the chosen separator
  const allowedChars = separator === ' ' ? 'a-zA-Z0-9 ' : 'a-zA-Z0-9-';
  const cleanPresetName = normalizedPresetName.replace(new RegExp(`[^${allowedChars}]`, 'g'), '');

  if (type === 'drum') {
    // Short drum key labels by index (from DrumKeyboard.tsx)
    // Updated to match current drum key mappings
    const drumShortLabels = [
      'KD1',
      'KD2',
      'SD1',
      'SD2',
      'RIM',
      'CLP',
      'TB',
      'SH',
      'CH',
      'CL1',
      'OH',
      'CAB',
      'LT1',
      'RC',
      'MT',
      'CC',
      'HT',
      'COW',
      'TRI',
      'LT2',
      'LC',
      'WS',
      'HC',
      'GUI',
    ];
    const drumLabel = drumShortLabels[index] || `DRUM${index + 1}`;

    return `${cleanPresetName}${separator}${drumLabel}.${extension}`;
  } else {
    // For multisample, use note names with proper MIDI mapping
    const noteString = midiNoteToString(index, mapping);
    return `${cleanPresetName}${separator}${noteString}.${extension}`;
  }
}

/**
 * Get the effective sample rate (NO upsampling)
 * Matches legacy behavior: "0"=keep original, "44100"=44.1kHz, "22050"=22kHz, "11025"=11kHz
 */
export function getEffectiveSampleRate(
  originalSampleRate: number,
  selectedRate: string | number,
): number {
  const selected = selectedRate.toString();

  if (selected === '0') {
    // Keep original
    return originalSampleRate;
  }

  const targetRate = parseInt(selected, 10);

  // If original is 48kHz, allow conversion to any standard rate
  if (originalSampleRate === 48000) {
    return targetRate;
  }

  // For other rates, prevent upsampling
  return Math.min(originalSampleRate, targetRate);
}

// Export metadata type for use in components
export type { WavMetadata };
