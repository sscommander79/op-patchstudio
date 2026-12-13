import { buildPeakSummary, PEAK_BLOCK_FRAMES, type ChannelPeaks } from './waveformPeakSummary';
import type { PeakSummary } from './waveformPeakSummary';
export { PEAK_BLOCK_FRAMES, type PeakSummary } from './waveformPeakSummary';

const cache = new WeakMap<AudioBuffer, PeakSummary>();

/** Project audio is immutable: trim/process replace buffers; Undo restores the original key. */
export function getPeakSummary(buffer: AudioBuffer): PeakSummary {
  const cached = cache.get(buffer);
  if (cached) return cached;
  const summary = buildPeakSummary(buffer);
  cache.set(buffer, summary);
  return summary;
}

/** Exact [start, end) extrema: cached whole blocks plus at most two partial block scans. */
export function queryPeaks(channel: ChannelPeaks, start: number, end: number, data: Float32Array) {
  const stop = Math.min(channel.length, end);
  let frame = Math.max(0, start);
  let min = 1;
  let max = -1;
  const include = (value: number) => {
    if (value < min) min = value;
    if (value > max) max = value;
  };
  while (frame < stop && frame % PEAK_BLOCK_FRAMES !== 0) include(data[frame++]);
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
  while (frame < stop) include(data[frame++]);
  return { min, max };
}
