// Audio format utilities for handling multiple file types
// Supports signature-validated WAV, AIF/AIFF and browser-decodable compressed audio.
//
// Implementation based on public AIF/AIFF format documentation and general best practices.
// No code was copied from proprietary or third-party sources.

import {
  decodeAudioAtSourceRate,
  parseNativeAudioHeader,
  wasResampledImport,
} from './nativeAudioDecoder';
import { audioContextManager } from './audioContext';
import { readWavMetadataFromArrayBuffer } from './audio';
import { completeAiffLoop, parseCommChunk, parseMarkChunk, parseInstChunk } from './aifParser';

// Audio format types
export type AudioFormat = 'wav' | 'aif' | 'aiff' | 'mp3' | 'm4a' | 'ogg' | 'flac';
export const AUDIO_FILE_ACCEPT = 'audio/*,.wav,.aif,.aiff,.mp3,.m4a,.ogg,.flac';

// Metadata interface for all audio formats
export interface AudioMetadata {
  format: AudioFormat;
  /** Browser-decoded dimensions (decodeAudioData may resample to its context). */
  sampleRate: number;
  bitDepth?: number;
  channels: number;
  duration: number;
  audioBuffer: AudioBuffer;
  fileSize: number;
  // MIDI note and loop data (common across formats)
  midiNote: number;
  loopStart: number;
  loopEnd: number;
  hasLoopData: boolean;
  /** Whether the file says that it loops, with both ends of the loop really in it. */
  bringsLoop?: boolean;
  // Format-specific metadata
  isFloat?: boolean; // Whether audio data is floating point (32-bit float, etc.)
  /** Verified source-container dimensions, when a dedicated parser provides them. */
  sourceSampleRate?: number;
  decodedSampleRate?: number;
  resampled?: boolean;
  sourceChannels?: number;
  rootNote?: number;
  loopPoints?: {
    start: number;
    end: number;
  }[];
}

// Parse AIF metadata from header only (no decodeAudioData)
// This function extracts audio metadata (sample rate, bit depth, channels, loop points, root note, etc.)
// directly from the AIF/AIFF file header. It does not attempt to decode the audio data for playback.
// This approach ensures robust metadata extraction even for files that are not supported by browser decoders.
//
// Implementation is original and based on the published AIF/AIFF file format specification.
// No code was copied from proprietary or third-party sources.
async function parseAifMetadata(
  arrayBuffer: ArrayBuffer,
  filename: string,
  mapping: 'C3' | 'C4' = 'C3',
  allowResampled = false,
  signal?: AbortSignal,
): Promise<AudioMetadata> {
  try {
    // Create a copy of the ArrayBuffer early to avoid detachment issues
    const bufferCopy = arrayBuffer.slice(0);
    const dataView = new DataView(bufferCopy);
    const textDecoder = new TextDecoder('ascii');

    // Check FORM header (standard for AIF/AIFF files)
    const form = textDecoder.decode(new Uint8Array(bufferCopy, 0, 4));
    if (form !== 'FORM') {
      throw new Error('Invalid AIF file: missing FORM header');
    }

    // Check AIFF/AIFC format identifier (bytes 8-11)
    const formatId = textDecoder.decode(new Uint8Array(bufferCopy, 8, 4));
    if (formatId !== 'AIFF' && formatId !== 'AIFC') {
      throw new Error(
        `Invalid AIF file: expected AIFF or AIFC format identifier, got "${formatId}"`,
      );
    }

    // Parse chunks in the file to extract metadata
    let offset = 12;
    let channels = 2;
    let numSampleFrames = 0;
    let bitDepth = 16;
    let sampleRate = 44100;
    let rawSampleRate = 44100;
    let isFloat = false;
    let compressionType: string | undefined;
    let foundComm = false;
    let loopStart: number | undefined;
    let loopEnd: number | undefined;
    let rootNote: number | undefined;
    let ssndOffset = 0;
    let ssndSize = 0;
    let foundLoopPoints = false;
    let instOffset: number | undefined;

    // Marker table for loop points
    let markersList: Array<{ id: number; position: number; name: string }> = [];

    // Iterate through all chunks in the file
    while (offset + 8 < bufferCopy.byteLength) {
      const chunkId = textDecoder.decode(new Uint8Array(bufferCopy, offset, 4));
      const chunkSize = dataView.getUint32(offset + 4, false);
      const chunkDataOffset = offset + 8;
      if (
        (chunkId === 'COMM' || chunkId === 'SSND') &&
        chunkDataOffset + chunkSize > bufferCopy.byteLength
      )
        throw new Error(`Truncated ${chunkId} chunk`);

      // Parse COMM chunk for core audio properties
      if (chunkId === 'COMM' && chunkSize >= 18) {
        const commChunk = parseCommChunk(
          dataView,
          bufferCopy,
          chunkDataOffset,
          chunkSize,
          formatId,
        );
        channels = commChunk.channels;
        numSampleFrames = commChunk.numSampleFrames;
        bitDepth = commChunk.bitDepth;
        sampleRate = commChunk.sampleRate;
        rawSampleRate = commChunk.rawSampleRate;
        isFloat = commChunk.isFloat;
        compressionType = commChunk.compressionType;
        foundComm = true;
      }

      // Parse MARK chunk for marker positions (used for loop points)
      if (chunkId === 'MARK') {
        markersList = parseMarkChunk(dataView, bufferCopy, chunkDataOffset);
        // Check for loop point markers by name (when no INST chunk is present)
        for (const marker of markersList) {
          const lowerName = marker.name.toLowerCase();
          if (lowerName.includes('loop start') || lowerName.includes('start')) {
            // Markers should be in sample frames - use position directly
            loopStart = marker.position;
            foundLoopPoints = true;
          } else if (lowerName.includes('loop end') || lowerName.includes('end')) {
            // Markers should be in sample frames - use position directly
            loopEnd = marker.position;
            foundLoopPoints = true;
          }
        }
      }

      // Parse INST chunk for root note and loop marker references
      if (chunkId === 'INST') {
        instOffset = chunkDataOffset;
        // Use the markersList from MARK chunk if available
        const instChunk = parseInstChunk(dataView, chunkDataOffset, markersList || []);
        // Get loop points from markers with validation
        if (instChunk.loopStart !== undefined) {
          loopStart = instChunk.loopStart;
          foundLoopPoints = true;
        }
        if (instChunk.loopEnd !== undefined) {
          loopEnd = instChunk.loopEnd;
          foundLoopPoints = true;
        }
        // Calculate root note from base note and detune
        if (instChunk.rootNote !== undefined) {
          rootNote = instChunk.rootNote;
        }
      }

      // Store SSND chunk info for audio data extraction
      if (chunkId === 'SSND') {
        ssndOffset = chunkDataOffset;
        ssndSize = chunkSize;
        if (!numSampleFrames) {
          const dataSize = chunkSize - 8; // Subtract offset and block size
          if (bitDepth && channels) {
            numSampleFrames = Math.floor(dataSize / ((bitDepth / 8) * channels));
          }
        }
      }

      // Move to next chunk (chunks are padded to even boundaries)
      offset += 8 + chunkSize + (chunkSize % 2);
    }

    if (!foundComm) throw new Error('AIFF is missing a COMM chunk');
    if (!Number.isInteger(channels) || channels < 1 || channels > 32)
      throw new Error('AIFF channel dimensions are invalid');
    if (!Number.isInteger(numSampleFrames) || numSampleFrames < 1)
      throw new Error('AIFF frame dimensions are invalid');
    if (!Number.isFinite(rawSampleRate) || rawSampleRate <= 0)
      throw new Error('AIFF sample rate is invalid');
    if (!Number.isInteger(bitDepth) || bitDepth < 1 || bitDepth > 64)
      throw new Error('AIFF bit depth is invalid');
    const decodedBytes = 24 + 4 * channels * numSampleFrames;
    if (!Number.isSafeInteger(decodedBytes) || decodedBytes > 128 * 1024 * 1024)
      throw new Error('AIFF decoded dimensions exceed the 128 MiB decoded-audio project limit');
    if (ssndOffset > 0) {
      if (ssndSize < 8) throw new Error('AIFF SSND extent is invalid');
      const soundOffset = dataView.getUint32(ssndOffset, false);
      if (soundOffset > ssndSize - 8) throw new Error('AIFF SSND extent is invalid');
      const uncompressed =
        formatId === 'AIFF' ||
        compressionType === undefined ||
        ['NONE', 'twos', 'sowt', 'fl32', 'fl64'].includes(compressionType);
      if (uncompressed) {
        const sourceBytes = Math.ceil(bitDepth / 8) * channels * numSampleFrames;
        if (!Number.isSafeInteger(sourceBytes) || sourceBytes > ssndSize - 8 - soundOffset)
          throw new Error('AIFF PCM extent is shorter than its declared dimensions');
      }
    }

    // Fallbacks and validation for missing or incomplete metadata
    if (!numSampleFrames && markersList.length > 0) {
      numSampleFrames = Math.max(...markersList.map((m) => m.position));
    }

    // Loop points are now used directly without Logic Pro scaling corrections

    // Validate and set loop points only if they were found in the file
    if (foundLoopPoints) {
      // Validate loop points are within audio duration
      const maxStartFrame = numSampleFrames - 1;

      if (loopStart !== undefined) {
        if (loopStart < 0 || loopStart > maxStartFrame) {
          console.warn(`[AIF PARSER] Invalid loop start ${loopStart}, clamping to valid range`);
          loopStart = Math.max(0, Math.min(loopStart, maxStartFrame));
        }
      } else {
        loopStart = 0;
      }

      if (loopEnd !== undefined) {
        if (loopEnd <= loopStart || loopEnd > numSampleFrames) {
          console.warn(`[AIF PARSER] Invalid loop end ${loopEnd}, clamping to valid range`);
          loopEnd = Math.max(loopStart + 1, Math.min(loopEnd, numSampleFrames));
        }
      } else {
        loopEnd = numSampleFrames;
      }
    } else {
      // No loop points found in file, set to defaults
      loopStart = 0;
      loopEnd = numSampleFrames;
    }

    const duration = numSampleFrames / sampleRate;

    const header = parseNativeAudioHeader(arrayBuffer);
    const audioBuffer = await decodeAudioAtSourceRate(arrayBuffer, header, allowResampled, signal);
    // The file header is authoritative, including unusual valid rates.
    sampleRate = header.sampleRate;

    // Extract root note from filename if not found in INST chunk
    let midiNote = rootNote ?? -1;
    if (rootNote === undefined) {
      try {
        const { parseFilename } = await import('./audio');
        const parsed = parseFilename(filename, mapping);
        if (parsed && parsed.length > 1) {
          midiNote = parsed[1];
        }
      } catch {
        // ignore filename parsing errors
      }
    }

    // Convert loop points from frames to seconds
    const loopStartSeconds = loopStart !== undefined ? loopStart / sampleRate : 0;
    const loopEndSeconds = loopEnd !== undefined ? loopEnd / sampleRate : duration;

    // Ensure rootNote is set on metadata if found in INST chunk
    const finalRootNote = rootNote !== undefined ? rootNote : undefined;

    // Return extracted metadata with audioBuffer (may be null if decoding failed)
    return {
      format: 'aiff',
      sampleRate: audioBuffer.sampleRate,
      bitDepth,
      channels: audioBuffer.numberOfChannels,
      duration: audioBuffer.duration,
      audioBuffer,
      decodedSampleRate: audioBuffer.sampleRate,
      resampled: wasResampledImport(audioBuffer),
      fileSize: bufferCopy.byteLength,
      midiNote,
      loopStart: loopStartSeconds,
      loopEnd: loopEndSeconds,
      hasLoopData: foundLoopPoints,
      bringsLoop: completeAiffLoop(dataView, instOffset, markersList, numSampleFrames),
      isFloat,
      rootNote: finalRootNote,
      sourceSampleRate: sampleRate,
      sourceChannels: channels,
    };
  } catch (error) {
    throw new Error(
      `Failed to parse AIF metadata: ${error instanceof Error ? error.message : 'Unknown error'}`,
      { cause: error },
    );
  }
}

async function parseBrowserDecodedMetadata(
  format: Extract<AudioFormat, 'mp3' | 'm4a' | 'ogg' | 'flac'>,
  arrayBuffer: ArrayBuffer,
  filename: string,
  fileSize: number,
  mapping: 'C3' | 'C4' = 'C3',
): Promise<AudioMetadata> {
  // For MP3, we rely on the Web Audio API to decode and extract basic info
  const audioContext = await audioContextManager.getAudioContext();
  const audioBuffer = await audioContext.decodeAudioData(arrayBuffer);

  // Extract root note from filename
  let midiNote = -1;
  try {
    const { parseFilename } = await import('./audio');
    const parsed = parseFilename(filename, mapping);
    if (parsed && parsed.length > 1) {
      midiNote = parsed[1];
    }
  } catch {
    // ignore filename parsing errors
  }

  return {
    format,
    sampleRate: audioBuffer.sampleRate,
    bitDepth: undefined,
    channels: audioBuffer.numberOfChannels,
    duration: audioBuffer.duration,
    audioBuffer,
    fileSize,
    midiNote,
    loopStart: audioBuffer.duration * 0.1,
    loopEnd: audioBuffer.duration * 0.9,
    hasLoopData: false,
    isFloat: undefined,
  };
}

// Read audio metadata from File object
export async function readAudioMetadata(
  file: File,
  mapping: 'C3' | 'C4' = 'C3',
  allowResampled = false,
  signal?: AbortSignal,
): Promise<AudioMetadata> {
  try {
    const arrayBuffer = await file.arrayBuffer();
    return await readAudioMetadataFromArrayBuffer(
      arrayBuffer,
      file.name,
      file.size,
      mapping,
      allowResampled,
      signal,
    );
  } catch (error) {
    throw new Error(
      `Failed to read audio metadata: ${error instanceof Error ? error.message : 'Unknown error'}`,
      { cause: error },
    );
  }
}

// Overloaded version that accepts ArrayBuffer directly
export async function readAudioMetadataFromArrayBuffer(
  arrayBuffer: ArrayBuffer,
  filename: string,
  fileSize: number,
  mapping: 'C3' | 'C4' = 'C3',
  allowResampled = false,
  signal?: AbortSignal,
): Promise<AudioMetadata> {
  try {
    // Detect file format
    const format = detectAudioFormat(arrayBuffer, filename);

    switch (format) {
      case 'wav': {
        const wavMetadata = await readWavMetadataFromArrayBuffer(
          arrayBuffer,
          filename,
          fileSize,
          mapping,
          allowResampled,
          signal,
        );
        // Convert WavMetadata to AudioMetadata
        return {
          format: 'wav' as const,
          sampleRate: wavMetadata.audioBuffer.sampleRate,
          bitDepth: wavMetadata.bitDepth,
          channels: wavMetadata.audioBuffer.numberOfChannels,
          duration: wavMetadata.audioBuffer.duration,
          audioBuffer: wavMetadata.audioBuffer,
          decodedSampleRate: wavMetadata.audioBuffer.sampleRate,
          resampled: wasResampledImport(wavMetadata.audioBuffer),
          fileSize: wavMetadata.fileSize,
          midiNote: wavMetadata.midiNote,
          loopStart: wavMetadata.loopStart,
          loopEnd: wavMetadata.loopEnd,
          hasLoopData: wavMetadata.hasLoopData,
          bringsLoop: wavMetadata.bringsLoop,
          isFloat: wavMetadata.isFloat,
          sourceSampleRate: wavMetadata.sampleRate,
          sourceChannels: wavMetadata.channels,
        };
      }
      case 'aif':
      case 'aiff':
        return await parseAifMetadata(arrayBuffer, filename, mapping, allowResampled, signal);
      case 'mp3':
      case 'm4a':
      case 'ogg':
      case 'flac':
        return await parseBrowserDecodedMetadata(format, arrayBuffer, filename, fileSize, mapping);
      default:
        throw new Error(`Unsupported audio format: ${format}`);
    }
  } catch (error) {
    throw new Error(
      `Failed to read audio metadata: ${error instanceof Error ? error.message : 'Unknown error'}`,
      { cause: error },
    );
  }
}

// Detect audio format from file header and extension
export function detectAudioFormat(arrayBuffer: ArrayBuffer, filename: string): AudioFormat {
  const extension = filename.toLowerCase().split('.').pop();
  const bytes = new Uint8Array(arrayBuffer);
  const fourCC = (offset: number) =>
    bytes.length >= offset + 4 ? String.fromCharCode(...bytes.subarray(offset, offset + 4)) : '';
  if (bytes.length >= 4) {
    const header = fourCC(0);
    if (header === 'RIFF' && fourCC(8) === 'WAVE') {
      return 'wav';
    }
    if (header === 'FORM' && (fourCC(8) === 'AIFF' || fourCC(8) === 'AIFC')) {
      return 'aiff';
    }
    if (header.startsWith('ID3') || (bytes[0] === 0xff && (bytes[1] & 0xe0) === 0xe0)) {
      return 'mp3';
    }
    if (header === 'fLaC') return 'flac';
    if (header === 'OggS') return 'ogg';
    if (fourCC(4) === 'ftyp') return 'm4a';
  }
  if (['wav', 'aif', 'aiff', 'mp3', 'm4a', 'ogg', 'flac'].includes(extension ?? ''))
    throw new Error(`Audio signature does not match ${extension?.toUpperCase()} content`);
  throw new Error(`Unsupported audio format: ${extension}`);
}

// Convert audio buffer to WAV with metadata preservation. Depth is strict: callers
// needing source-depth routing and warnings must use device export planning first.
export async function audioBufferToWavWithMetadata(
  audioBuffer: AudioBuffer,
  metadata: AudioMetadata,
  bitDepth: number = 16,
): Promise<Blob> {
  const { audioBufferToWav } = await import('./wavExport');

  // Use metadata loop points if available
  // Convert from seconds to frames since audioBufferToWav expects frame indices
  const options = {
    rootNote: metadata.rootNote ?? metadata.midiNote,
    loopStart: metadata.hasLoopData
      ? Math.floor(metadata.loopStart * audioBuffer.sampleRate)
      : undefined,
    loopEnd: metadata.hasLoopData
      ? Math.floor(metadata.loopEnd * audioBuffer.sampleRate)
      : undefined,
  };

  return await audioBufferToWav(audioBuffer, bitDepth, options);
}

// Validate audio file format
export function isValidAudioFile(file: File): boolean {
  const validTypes = [
    'audio/wav',
    'audio/aiff',
    'audio/aif',
    'audio/mpeg',
    'audio/mp3',
    'audio/mp4',
    'audio/ogg',
    'audio/flac',
  ];

  const validExtensions = ['.wav', '.aif', '.aiff', '.mp3', '.m4a', '.ogg', '.flac'];

  // Check MIME type
  if (validTypes.includes(file.type)) {
    return true;
  }

  // Check file extension
  const extension = file.name.toLowerCase();
  return validExtensions.some((ext) => extension.endsWith(ext));
}
