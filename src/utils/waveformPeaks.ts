/** Fixed resolution, independent of canvas width. Edge fragments retain exact mono pixels. */
export const PEAK_BLOCK_FRAMES = 64;
interface ChannelPeaks {
  readonly data: Float32Array;
  readonly min: Float32Array;
  readonly max: Float32Array;
  readonly leaves: number;
}
export interface PeakSummary {
  readonly blockFrames: number;
  readonly channels: readonly ChannelPeaks[];
}
const cache = new WeakMap<AudioBuffer, PeakSummary>();

/** Project audio is immutable: trim/process replace buffers; Undo restores the original key. */
export function getPeakSummary(buffer: AudioBuffer): PeakSummary {
  const cached = cache.get(buffer);
  if (cached) return cached;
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
    return { data, min, max, leaves };
  });
  const summary: PeakSummary = { blockFrames: PEAK_BLOCK_FRAMES, channels };
  cache.set(buffer, summary);
  return summary;
}

/** Exact [start, end) extrema: cached whole blocks plus at most two partial block scans. */
export function queryPeaks(channel: ChannelPeaks, start: number, end: number) {
  const stop = Math.min(channel.data.length, end);
  let frame = Math.max(0, start);
  let min = 1;
  let max = -1;
  const include = (value: number) => {
    if (value < min) min = value;
    if (value > max) max = value;
  };
  while (frame < stop && frame % PEAK_BLOCK_FRAMES !== 0) include(channel.data[frame++]);
  const lastBlock = Math.floor(stop / PEAK_BLOCK_FRAMES);
  let left = channel.leaves + Math.floor(frame / PEAK_BLOCK_FRAMES);
  let right = channel.leaves + lastBlock;
  while (left < right) {
    if (left % 2) {
      min = Math.min(min, channel.min[left]);
      max = Math.max(max, channel.max[left++]);
    }
    if (right % 2) {
      --right;
      min = Math.min(min, channel.min[right]);
      max = Math.max(max, channel.max[right]);
    }
    left = Math.floor(left / 2);
    right = Math.floor(right / 2);
  }
  frame = Math.max(frame, lastBlock * PEAK_BLOCK_FRAMES);
  while (frame < stop) include(channel.data[frame++]);
  return { min, max };
}
