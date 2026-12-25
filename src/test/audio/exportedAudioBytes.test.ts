import { describe, expect, it } from 'vitest';
import { encodeAiff } from '../../audio/processing/encodeAiff';
import { encodeWav } from '../../audio/processing/encodeWav';
import { exportedAudioBytes } from '../../utils/audioExport';

const metadata = [
  ['no root and no loop', {}],
  ['a root', { rootNote: 60 }],
  ['a loop', { loopStart: 1, loopEnd: 5 }],
  ['a loop over the whole sound', { loopStart: 0, loopEnd: 10_000 }],
  ['a root and a loop', { rootNote: 0, loopStart: 2, loopEnd: 3 }],
] as const;
const formats = [
  ...[8, 12, 16, 24].map((bitDepth) => ({ format: 'wav', bitDepth, isFloat: false }) as const),
  ...[8, 12, 16, 24, 32].map((bitDepth) => ({ format: 'aiff', bitDepth, isFloat: false }) as const),
  { format: 'aiff', bitDepth: 32, isFloat: true } as const,
];

describe.each(formats)(
  'the size of $format files of $bitDepth bits (float $isFloat)',
  (options) => {
    it.each(metadata)('is what the encoder writes, with %s', (_name, extra) => {
      for (const frames of [1, 6, 7, 100, 101])
        for (const channels of [1, 2]) {
          const audio = {
            sampleRate: 44_100,
            channels: Array.from({ length: channels }, () => new Float32Array(frames).fill(0.25)),
          };
          const { format, ...encoding } = options;
          const file =
            format === 'wav'
              ? encodeWav(audio, { bitDepth: encoding.bitDepth, ...extra })
              : encodeAiff(audio, { ...encoding, ...extra });
          expect(exportedAudioBytes(frames, channels, { ...options, ...extra })).toBe(
            file.byteLength,
          );
        }
    });
  },
);
