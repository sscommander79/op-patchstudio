/** Fixed resolution, independent of canvas width. Edge fragments retain exact mono pixels. */
export const PEAK_BLOCK_FRAMES = 64;
export interface ChannelPeaks {
  readonly length: number;
  readonly min: Float32Array;
  readonly max: Float32Array;
  readonly leaves: number;
}
export interface PeakSummary {
  readonly blockFrames: number;
  readonly channels: readonly ChannelPeaks[];
}

/** Full scan, called only on a cache miss; never retain Web Audio-owned channel views. */
export function buildPeakSummary(buffer: AudioBuffer): PeakSummary {
  const channels = Array.from({ length: buffer.numberOfChannels }, (_, channel): ChannelPeaks => {
    const data = buffer.getChannelData(channel);
    const blocks = Math.ceil(data.length / PEAK_BLOCK_FRAMES);
    const leaves = 2 ** Math.ceil(Math.log2(Math.max(1, blocks)));
    const min = new Float32Array(leaves * 2).fill(1);
    const max = new Float32Array(leaves * 2).fill(-1);
    for (let frame = 0; frame < data.length; frame++) {
      const bucket = leaves + Math.floor(frame / PEAK_BLOCK_FRAMES);
      // Match the legacy comparisons, including silence, non-finite values and headroom.
      if (data[frame] < min[bucket]) min[bucket] = data[frame];
      if (data[frame] > max[bucket]) max[bucket] = data[frame];
    }
    for (let node = leaves - 1; node > 0; node--) {
      min[node] = Math.min(min[node * 2], min[node * 2 + 1]);
      max[node] = Math.max(max[node * 2], max[node * 2 + 1]);
    }
    return { length: data.length, min, max, leaves };
  });
  return { blockFrames: PEAK_BLOCK_FRAMES, channels };
}
