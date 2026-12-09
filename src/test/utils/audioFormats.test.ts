import { describe, it, expect, vi, beforeEach } from 'vitest';
import { readFileSync } from 'node:fs';
import {
  readAudioMetadata,
  readAudioMetadataFromArrayBuffer,
  detectAudioFormat,
  isValidAudioFile,
  audioBufferToWavWithMetadata,
  type AudioMetadata,
} from '../../utils/audioFormats';

// Mock AudioContext for testing
const mockAudioContext = {
  decodeAudioData: vi.fn(),
  createBuffer: vi.fn((channels, length, sampleRate) => ({
    length,
    sampleRate,
    numberOfChannels: channels,
    duration: length / sampleRate,
    getChannelData: (_channel: number) => {
      const data = new Float32Array(length);
      // Return silent buffer by default
      return data;
    },
    copyFromChannel: vi.fn(),
    copyToChannel: vi.fn(),
  })),
  createDynamicsCompressor: vi.fn(() => ({
    threshold: { value: 0 },
    knee: { value: 0 },
    ratio: { value: 0 },
    attack: { value: 0 },
    release: { value: 0 },
    connect: vi.fn(),
    reduction: 0,
    channelCount: 2,
    channelCountMode: 'max' as ChannelCountMode,
    channelInterpretation: 'speakers' as ChannelInterpretation,
    context: undefined as unknown as BaseAudioContext,
    numberOfInputs: 1,
    numberOfOutputs: 1,
    disconnect: () => {},
    addEventListener: () => {},
    removeEventListener: () => {},
    dispatchEvent: () => false,
  })),
};

vi.mock('../../utils/audioContext', () => ({
  audioContextManager: {
    getAudioContext: () => Promise.resolve(mockAudioContext),
    createOfflineContext: vi.fn(),
  },
}));

// Mock the audio utility functions
vi.mock('../../utils/audio', () => ({
  readWavMetadataFromArrayBuffer: vi.fn(),
  parseFilename: vi.fn(),
  audioBufferToWav: vi.fn(() => new Blob(['mock wav data'], { type: 'audio/wav' })),
}));

describe('audioFormats', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockAudioContext.decodeAudioData.mockReset();

    // Setup default mock behavior
    mockAudioContext.decodeAudioData.mockResolvedValue({
      length: 44100,
      sampleRate: 44100,
      numberOfChannels: 1,
      duration: 1.0,
      getChannelData: () => new Float32Array(44100),
      copyFromChannel: vi.fn(),
      copyToChannel: vi.fn(),
    });
  });

  describe('detectAudioFormat', () => {
    it('should detect WAV format from header', () => {
      const wavHeader = new ArrayBuffer(44);

      // Write RIFF header
      const textEncoder = new TextEncoder();
      const riffBytes = textEncoder.encode('RIFF');
      new Uint8Array(wavHeader, 0, 4).set(riffBytes);
      new Uint8Array(wavHeader, 8, 4).set(textEncoder.encode('WAVE'));

      const format = detectAudioFormat(wavHeader, 'test.wav');
      expect(format).toBe('wav');
    });

    it('should detect AIFF format from header', () => {
      const aiffHeader = new ArrayBuffer(44);

      // Write FORM header
      const textEncoder = new TextEncoder();
      const formBytes = textEncoder.encode('FORM');
      new Uint8Array(aiffHeader, 0, 4).set(formBytes);
      new Uint8Array(aiffHeader, 8, 4).set(textEncoder.encode('AIFF'));

      const format = detectAudioFormat(aiffHeader, 'test.aiff');
      expect(format).toBe('aiff');
    });

    it('should detect MP3 format from header', () => {
      const mp3Header = new ArrayBuffer(44);

      // Write ID3 header
      const textEncoder = new TextEncoder();
      const id3Bytes = textEncoder.encode('ID3');
      new Uint8Array(mp3Header, 0, 4).set(id3Bytes);

      const format = detectAudioFormat(mp3Header, 'test.mp3');
      expect(format).toBe('mp3');
    });

    it('rejects an advertised extension when the file signature does not match', () => {
      const unknownHeader = new ArrayBuffer(44);
      expect(() => detectAudioFormat(unknownHeader, 'test.wav')).toThrow(/signature/i);
    });

    it('should throw error for unsupported format', () => {
      const unknownHeader = new ArrayBuffer(44);

      expect(() => detectAudioFormat(unknownHeader, 'test.xyz')).toThrow(
        'Unsupported audio format: xyz',
      );
    });
  });

  describe('isValidAudioFile', () => {
    it('should validate audio files by MIME type', () => {
      const validFiles = [
        new File([''], 'test.wav', { type: 'audio/wav' }),
        new File([''], 'test.aiff', { type: 'audio/aiff' }),
        new File([''], 'test.mp3', { type: 'audio/mpeg' }),
        new File([''], 'test.m4a', { type: 'audio/mp4' }),
        new File([''], 'test.ogg', { type: 'audio/ogg' }),
        new File([''], 'test.flac', { type: 'audio/flac' }),
      ];

      validFiles.forEach((file) => {
        expect(isValidAudioFile(file)).toBe(true);
      });
    });

    it('should validate audio files by extension', () => {
      const validFiles = [
        new File([''], 'test.wav', { type: 'application/octet-stream' }),
        new File([''], 'test.aif', { type: 'application/octet-stream' }),
        new File([''], 'test.aiff', { type: 'application/octet-stream' }),
        new File([''], 'test.mp3', { type: 'application/octet-stream' }),
        new File([''], 'test.m4a', { type: 'application/octet-stream' }),
        new File([''], 'test.ogg', { type: 'application/octet-stream' }),
        new File([''], 'test.flac', { type: 'application/octet-stream' }),
      ];

      validFiles.forEach((file) => {
        expect(isValidAudioFile(file)).toBe(true);
      });
    });

    it('should reject invalid audio files', () => {
      const invalidFiles = [
        new File([''], 'test.txt', { type: 'text/plain' }),
        new File([''], 'test.jpg', { type: 'image/jpeg' }),
        new File([''], 'test.xyz', { type: 'application/octet-stream' }),
      ];

      invalidFiles.forEach((file) => {
        expect(isValidAudioFile(file)).toBe(false);
      });
    });
  });

  describe('readAudioMetadata', () => {
    it.each([
      ['flac', 'fLaC'],
      ['ogg', 'OggS'],
      ['m4a', '\u0000\u0000\u0000\u0018ftyp'],
    ] as const)(
      'accepts browser-decodable %s by signature and keeps source depth unknown',
      async (format, header) => {
        const bytes = new Uint8Array(64);
        for (let index = 0; index < header.length; index++) bytes[index] = header.charCodeAt(index);
        const metadata = await readAudioMetadataFromArrayBuffer(
          bytes.buffer,
          `sample.${format}`,
          bytes.length,
          'C3',
        );
        expect(metadata).toMatchObject({
          format,
          bitDepth: undefined,
          sampleRate: 44100,
          channels: 1,
        });
        expect(metadata.sourceSampleRate).toBeUndefined();
        expect(metadata.sourceChannels).toBeUndefined();
        expect(metadata.audioBuffer.length).toBe(44100);
      },
    );

    it('does not invent PCM source depth for decoded MP3', async () => {
      const bytes = new Uint8Array(64);
      bytes.set(new TextEncoder().encode('ID3'));
      const metadata = await readAudioMetadataFromArrayBuffer(
        bytes.buffer,
        'sample.mp3',
        bytes.length,
        'C3',
      );
      expect(metadata.bitDepth).toBeUndefined();
      expect(metadata.isFloat).toBeUndefined();
    });
    it('rejects impossible known AIFF dimensions before invoking a decoder or allocator', async () => {
      const source = readFileSync('tests/fixtures/task7-audio/sample.aiff');
      const bytes = new Uint8Array(source),
        view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
      view.setUint32(22, 1_000_000_000, false);
      await expect(
        readAudioMetadataFromArrayBuffer(bytes.buffer, 'declared-billion.aiff', bytes.length, 'C3'),
      ).rejects.toThrow(/dimension|extent|truncated|budget/i);
      expect(mockAudioContext.decodeAudioData).not.toHaveBeenCalled();
      expect(mockAudioContext.createBuffer).not.toHaveBeenCalled();
    });
    it('rejects AIFF when neither browser nor manual decoding yields audio frames', async () => {
      mockAudioContext.decodeAudioData.mockRejectedValueOnce(
        new DOMException('unsupported', 'EncodingError'),
      );
      const bytes = new Uint8Array(38),
        view = new DataView(bytes.buffer),
        encoder = new TextEncoder();
      bytes.set(encoder.encode('FORM'), 0);
      view.setUint32(4, 30, false);
      bytes.set(encoder.encode('AIFF'), 8);
      bytes.set(encoder.encode('COMM'), 12);
      view.setUint32(16, 18, false);
      view.setUint16(20, 1, false);
      view.setUint32(22, 8, false);
      view.setUint16(26, 16, false);
      view.setUint16(28, 0x400e, false);
      view.setUint32(30, 0xbb800000, false);
      await expect(
        readAudioMetadataFromArrayBuffer(bytes.buffer, 'broken.aiff', bytes.length, 'C3'),
      ).rejects.toThrow(/decode|sample rate/i);
    });
    it('manually decodes AIFF fallback without allocating a live AudioContext', async () => {
      mockAudioContext.decodeAudioData.mockRejectedValueOnce(
        new DOMException('unsupported', 'EncodingError'),
      );
      const liveContext = vi.fn(() => {
        throw new Error('manual fallback must not create a live context');
      });
      vi.stubGlobal('AudioContext', liveContext);
      try {
        const source = readFileSync('tests/fixtures/task7-audio/sample.aiff');
        const bytes = new Uint8Array(source);
        const metadata = await readAudioMetadataFromArrayBuffer(
          bytes.buffer,
          'fallback.aiff',
          bytes.length,
          'C3',
        );
        expect(metadata.audioBuffer).toBeInstanceOf(AudioBuffer);
        expect(metadata.audioBuffer.length).toBeGreaterThan(0);
        expect(liveContext).not.toHaveBeenCalled();
      } finally {
        vi.unstubAllGlobals();
      }
    });
    it('leaves an AIFF without embedded or filename pitch unresolved', async () => {
      const { parseFilename } = await import('../../utils/audio');
      vi.mocked(parseFilename).mockReturnValue(['mystery', -1]);
      const bytes = new Uint8Array(readFileSync('tests/fixtures/task7-audio/sample.aiff'));
      const metadata = await readAudioMetadataFromArrayBuffer(
        bytes.buffer,
        'mystery.aiff',
        bytes.length,
        'C3',
      );
      expect(metadata.midiNote).toBe(-1);
    });
    it('should read WAV metadata', async () => {
      const { readWavMetadataFromArrayBuffer } = await import('../../utils/audio');
      const mockWavMetadata = {
        format: 'PCM',
        sampleRate: 44100,
        bitDepth: 16,
        channels: 1,
        dataLength: 44100,
        duration: 1.0,
        audioBuffer: mockAudioContext.createBuffer(1, 44100, 44100),
        fileSize: 44144,
        midiNote: 60,
        loopStart: 0.1,
        loopEnd: 0.9,
        hasLoopData: true,
      };

      vi.mocked(readWavMetadataFromArrayBuffer).mockResolvedValue(mockWavMetadata);

      const file = new File(['mock wav data'], 'test.wav', { type: 'audio/wav' });
      // Mock the arrayBuffer method
      const wavBytes = new ArrayBuffer(44);
      new Uint8Array(wavBytes, 0, 4).set(new TextEncoder().encode('RIFF'));
      new Uint8Array(wavBytes, 8, 4).set(new TextEncoder().encode('WAVE'));
      file.arrayBuffer = vi.fn().mockResolvedValue(wavBytes);

      const metadata = await readAudioMetadata(file, 'C3');

      expect(metadata.format).toBe('wav');
      expect(metadata.sampleRate).toBe(44100);
      expect(metadata.midiNote).toBe(60);
      expect(metadata.hasLoopData).toBe(true);
    });

    it('should read AIF metadata', async () => {
      // Create a mock AIF file with proper structure
      const aiffBuffer = new ArrayBuffer(88200 + 126);
      const dataView = new DataView(aiffBuffer);

      // Write FORM header
      const textEncoder = new TextEncoder();
      new Uint8Array(aiffBuffer, 0, 4).set(textEncoder.encode('FORM'));
      dataView.setUint32(4, 296, false); // Big-endian chunk size
      new Uint8Array(aiffBuffer, 8, 4).set(textEncoder.encode('AIFF'));

      // Write COMM chunk at offset 12
      new Uint8Array(aiffBuffer, 12, 4).set(textEncoder.encode('COMM'));
      dataView.setUint32(16, 18, false); // COMM chunk size
      dataView.setUint16(20, 1, false); // channels
      dataView.setUint32(22, 44100, false); // numSampleFrames
      dataView.setUint16(26, 16, false); // bitDepth
      dataView.setUint16(28, 0x400e, false); // exponent
      dataView.setUint32(30, 0xac440000, false); // mantissa (44100)

      // Write MARK chunk at offset 38
      new Uint8Array(aiffBuffer, 38, 4).set(textEncoder.encode('MARK'));
      dataView.setUint32(42, 36, false); // two padded marker records
      dataView.setUint16(46, 2, false); // numMarkers
      // First marker: loop start
      dataView.setUint16(48, 1, false); // id
      dataView.setUint32(50, 4410, false); // position (0.1s)
      dataView.setUint8(54, 10); // name length
      new Uint8Array(aiffBuffer, 55, 10).set(textEncoder.encode('loop start'));
      // Second marker: loop end
      dataView.setUint16(66, 2, false); // id
      dataView.setUint32(68, 39690, false); // position (0.9s)
      dataView.setUint8(72, 8); // name length
      new Uint8Array(aiffBuffer, 73, 8).set(textEncoder.encode('loop end'));
      // Write INST chunk at offset 74 (immediately after MARK chunk: 38 + 8 + 28 = 74)
      new Uint8Array(aiffBuffer, 82, 4).set(textEncoder.encode('INST'));
      dataView.setUint32(86, 20, false); // INST chunk size
      dataView.setUint8(90, 60); // baseNote (middle C)
      dataView.setInt8(91, 0); // detune
      dataView.setUint8(92, 0); // lowNote
      dataView.setUint8(93, 127); // highNote
      dataView.setUint8(94, 0); // lowVelocity
      dataView.setUint8(95, 127); // highVelocity
      dataView.setInt16(96, 0, false); // gain
      // Sustain loop references marker 1 for start, marker 2 for end
      dataView.setUint16(98, 1, false); // playMode (forward)
      dataView.setUint16(100, 1, false); // beginLoop (marker id 1 - loop start)
      dataView.setUint16(102, 2, false); // endLoop (marker id 2 - loop end)
      // Release loop (not used in this test)
      dataView.setUint16(104, 0, false); // playMode (no loop)
      dataView.setUint16(106, 0, false); // beginLoop (unused)
      dataView.setUint16(108, 0, false); // endLoop (unused)
      new Uint8Array(aiffBuffer, 110, 4).set(textEncoder.encode('SSND'));
      dataView.setUint32(114, 88208, false);
      dataView.setUint32(4, aiffBuffer.byteLength - 8, false);
      const file = new File([aiffBuffer], 'test.aiff', { type: 'audio/aiff' });
      // Mock the arrayBuffer method
      file.arrayBuffer = vi.fn().mockResolvedValue(aiffBuffer);
      const metadata = await readAudioMetadata(file, 'C3');
      expect(metadata.format).toBe('aiff');
      expect(metadata.sampleRate).toBe(44100);
      expect(metadata.bitDepth).toBe(16);
      expect(metadata.channels).toBe(1);
      expect(metadata.rootNote).toBe(60);
      expect(metadata.midiNote).toBe(60);
      expect(metadata.hasLoopData).toBe(true);
      expect(metadata.loopStart).toBeCloseTo(0.1, 0);
      expect(metadata.loopEnd).toBeCloseTo(0.9, 0);
    });

    it('should read MP3 metadata', async () => {
      const { parseFilename } = await import('../../utils/audio');
      vi.mocked(parseFilename).mockReturnValue(['test', 60]);

      const file = new File(['mock mp3 data'], 'test.mp3', { type: 'audio/mpeg' });
      // Mock the arrayBuffer method
      const mp3Bytes = new ArrayBuffer(44);
      new Uint8Array(mp3Bytes, 0, 3).set(new TextEncoder().encode('ID3'));
      file.arrayBuffer = vi.fn().mockResolvedValue(mp3Bytes);

      const metadata = await readAudioMetadata(file, 'C3');

      expect(metadata.format).toBe('mp3');
      expect(metadata.bitDepth).toBeUndefined();
      expect(metadata.midiNote).toBe(60);
      expect(metadata.hasLoopData).toBe(false);
    });

    it('should handle unsupported format', async () => {
      const file = new File(['mock data'], 'test.xyz', { type: 'application/octet-stream' });
      // Mock the arrayBuffer method
      file.arrayBuffer = vi.fn().mockResolvedValue(new ArrayBuffer(44));

      await expect(readAudioMetadata(file, 'C3')).rejects.toThrow('Unsupported audio format: xyz');
    });
  });

  describe('readAudioMetadataFromArrayBuffer', () => {
    it('should convert WAV metadata to AudioMetadata format', async () => {
      const { readWavMetadataFromArrayBuffer } = await import('../../utils/audio');
      const mockWavMetadata = {
        format: 'PCM',
        sampleRate: 44100,
        bitDepth: 16,
        channels: 1,
        dataLength: 44100,
        duration: 1.0,
        audioBuffer: mockAudioContext.createBuffer(1, 44100, 44100),
        fileSize: 44144,
        midiNote: 60,
        loopStart: 0.1,
        loopEnd: 0.9,
        hasLoopData: true,
      };

      vi.mocked(readWavMetadataFromArrayBuffer).mockResolvedValue(mockWavMetadata);

      const buffer = new ArrayBuffer(44);
      new Uint8Array(buffer, 0, 4).set(new TextEncoder().encode('RIFF'));
      new Uint8Array(buffer, 8, 4).set(new TextEncoder().encode('WAVE'));
      const metadata = await readAudioMetadataFromArrayBuffer(buffer, 'test.wav', 44144, 'C3');

      expect(metadata.format).toBe('wav');
      expect(metadata.sampleRate).toBe(44100);
      expect(metadata.bitDepth).toBe(16);
      expect(metadata.channels).toBe(1);
      expect(metadata.duration).toBe(1.0);
      expect(metadata.fileSize).toBe(44144);
      expect(metadata.midiNote).toBe(60);
      expect(metadata.loopStart).toBe(0.1);
      expect(metadata.loopEnd).toBe(0.9);
      expect(metadata.hasLoopData).toBe(true);
    });
  });

  describe('audioBufferToWavWithMetadata', () => {
    it('should convert audio buffer to WAV with metadata', async () => {
      const audioBuffer = mockAudioContext.createBuffer(1, 44100, 44100);
      const metadata: AudioMetadata = {
        format: 'wav',
        sampleRate: 44100,
        bitDepth: 16,
        channels: 1,
        duration: 1.0,
        audioBuffer,
        fileSize: 44144,
        midiNote: 60,
        loopStart: 0.1,
        loopEnd: 0.9,
        hasLoopData: true,
        rootNote: 60,
      };

      const blob = await audioBufferToWavWithMetadata(audioBuffer, metadata, 16);

      expect(blob).toBeInstanceOf(Blob);
      expect(blob.type).toBe('audio/wav');
    });
  });

  describe('AIF metadata parsing edge cases', () => {
    it('should handle AIF files without INST chunk', async () => {
      const aiffBuffer = new ArrayBuffer(88200 + 54);
      const dataView = new DataView(aiffBuffer);

      // Write FORM header
      const textEncoder = new TextEncoder();
      new Uint8Array(aiffBuffer, 0, 4).set(textEncoder.encode('FORM'));
      dataView.setUint32(4, 96, false);
      new Uint8Array(aiffBuffer, 8, 4).set(textEncoder.encode('AIFF'));

      // Write COMM chunk only
      new Uint8Array(aiffBuffer, 12, 4).set(textEncoder.encode('COMM'));
      dataView.setUint32(16, 18, false);
      dataView.setUint16(20, 1, false);
      dataView.setUint32(22, 44100, false);
      dataView.setUint16(26, 16, false);
      dataView.setUint16(28, 0x400e, false);
      dataView.setUint32(30, 0xac440000, false);

      const { parseFilename } = await import('../../utils/audio');
      vi.mocked(parseFilename).mockReturnValue(['test', 72]);

      new Uint8Array(aiffBuffer, 38, 4).set(textEncoder.encode('SSND'));
      dataView.setUint32(42, 88208, false);
      dataView.setUint32(4, aiffBuffer.byteLength - 8, false);
      const file = new File([aiffBuffer], 'test.aiff', { type: 'audio/aiff' });
      // Mock the arrayBuffer method
      file.arrayBuffer = vi.fn().mockResolvedValue(aiffBuffer);

      const metadata = await readAudioMetadata(file, 'C3');

      expect(metadata.format).toBe('aiff');
      expect(metadata.midiNote).toBe(72); // From filename
      expect(metadata.hasLoopData).toBe(false);
    });

    it('should handle AIF files with MARK chunk', async () => {
      const aiffBuffer = new ArrayBuffer(88200 + 98);
      const dataView = new DataView(aiffBuffer);

      // Write FORM header
      const textEncoder = new TextEncoder();
      new Uint8Array(aiffBuffer, 0, 4).set(textEncoder.encode('FORM'));
      dataView.setUint32(4, 196, false);
      new Uint8Array(aiffBuffer, 8, 4).set(textEncoder.encode('AIFF'));

      // Write COMM chunk
      new Uint8Array(aiffBuffer, 12, 4).set(textEncoder.encode('COMM'));
      dataView.setUint32(16, 18, false);
      dataView.setUint16(20, 1, false);
      dataView.setUint32(22, 44100, false);
      dataView.setUint16(26, 16, false);
      dataView.setUint16(28, 0x400e, false);
      dataView.setUint32(30, 0xac440000, false);

      // Write MARK chunk
      new Uint8Array(aiffBuffer, 38, 4).set(textEncoder.encode('MARK'));
      dataView.setUint32(42, 36, false); // two padded marker records
      dataView.setUint16(46, 2, false); // numMarkers

      // First marker: loop start
      dataView.setUint16(48, 1, false); // id
      dataView.setUint32(50, 4410, false); // position (0.1s)
      dataView.setUint8(54, 10); // name length
      new Uint8Array(aiffBuffer, 55, 10).set(textEncoder.encode('loop start'));

      // Second marker: loop end
      dataView.setUint16(66, 2, false); // id
      dataView.setUint32(68, 39690, false); // position (0.9s)
      dataView.setUint8(72, 8); // name length
      new Uint8Array(aiffBuffer, 73, 8).set(textEncoder.encode('loop end'));

      new Uint8Array(aiffBuffer, 82, 4).set(textEncoder.encode('SSND'));
      dataView.setUint32(86, 88208, false);
      dataView.setUint32(4, aiffBuffer.byteLength - 8, false);
      const file = new File([aiffBuffer], 'test.aiff', { type: 'audio/aiff' });
      // Mock the arrayBuffer method
      file.arrayBuffer = vi.fn().mockResolvedValue(aiffBuffer);

      const metadata = await readAudioMetadata(file, 'C3');

      expect(metadata.format).toBe('aiff');
      expect(metadata.hasLoopData).toBe(true);
      expect(metadata.loopStart).toBeCloseTo(0.1, 0);
      expect(metadata.loopEnd).toBeCloseTo(0.9, 0);
    });
  });
});
