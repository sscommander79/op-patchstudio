import { cleanup, render } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { SmallWaveform } from '../../components/common/SmallWaveform';
import { getPeakSummary, queryPeaks, PEAK_BLOCK_FRAMES } from '../../utils/waveformPeaks';
import * as peakBuilder from '../../utils/waveformPeakSummary';
import { materializeSlice } from '../../utils/audioSlicing';
import { normalizeAudioBuffer } from '../../utils/audio';
import { initialState, appReducer } from '../../context/AppContext';
import { createHistory, reduceHistory } from '../../utils/projectHistory';
import { duplicateZone } from '../fixtures/n5aLegacyDuplicates';

function audio(length = 1024, channels = 1) {
  const buffer = new AudioBuffer({ length, numberOfChannels: channels, sampleRate: 8000 });
  buffer.copyToChannel(
    Float32Array.from({ length }, (_, i) => 0.25 * Math.sin((i * Math.PI) / 16)),
    0,
  );
  return buffer;
}

// Independent copy of the pre-N7a mono rectangle calculation, for byte-preserving drawing.
function legacyRects(buffer: AudioBuffer, width: number, height: number) {
  const data = buffer.getChannelData(0);
  const step = Math.ceil(data.length / width);
  return Array.from({ length: width }, (_, i) => {
    let min = 1;
    let max = -1;
    for (let j = 0; j < step; j++) {
      const datum = data[i * step + j];
      if (datum < min) min = datum;
      if (datum > max) max = datum;
    }
    return [i, ((1 + min) * height) / 2, 1, Math.max(1, ((max - min) * height) / 2)];
  });
}

const rect = vi.fn();
const fill = vi.fn();
const context = {
  rect,
  fill,
  beginPath: vi.fn(),
  clearRect: vi.fn(),
  fillRect: vi.fn(),
  moveTo: vi.fn(),
  lineTo: vi.fn(),
  stroke: vi.fn(),
  setLineDash: vi.fn(),
  setTransform: vi.fn(),
  scale: vi.fn(),
} as unknown as CanvasRenderingContext2D;

beforeEach(() => {
  rect.mockClear();
  fill.mockClear();
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(context);
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe('inline stereo waveforms and immutable-buffer peak cache', () => {
  it('redraws identical peaks after previously returned channel views are detached', () => {
    const pcm = audio(1024).getChannelData(0).slice();
    const returned: Float32Array[] = [];
    const buffer = {
      length: pcm.length,
      numberOfChannels: 1,
      sampleRate: 8000,
      duration: pcm.length / 8000,
      getChannelData: () => {
        const fresh = pcm.slice();
        returned.push(fresh);
        return fresh;
      },
    } as unknown as AudioBuffer;
    const summary = getPeakSummary(buffer);
    const view = render(<SmallWaveform audioBuffer={buffer} />);
    const before = [...rect.mock.calls];
    expect(before.some((call) => call[3] > 1)).toBe(true);
    for (const data of returned) {
      structuredClone(data.buffer, { transfer: [data.buffer] });
      expect(data.length).toBe(0);
    }
    rect.mockClear();
    view.rerender(<SmallWaveform audioBuffer={buffer} inPoint={1} />);
    expect(getPeakSummary(buffer)).toBe(summary);
    expect(rect.mock.calls).toEqual(before);
  });

  it('draws distinct left sine and right silence peaks in separate channel lanes', () => {
    const buffer = audio(1024, 2);
    const summary = getPeakSummary(buffer);
    expect(queryPeaks(summary.channels[0], 0, buffer.length, buffer.getChannelData(0)).max).toBe(
      0.25,
    );
    expect(queryPeaks(summary.channels[1], 0, buffer.length, buffer.getChannelData(1))).toEqual({
      min: 0,
      max: 0,
    });
    render(<SmallWaveform audioBuffer={buffer} />);
    expect(fill).toHaveBeenCalledTimes(2);
    expect(rect).toHaveBeenCalledTimes(600);
    const left = rect.mock.calls.slice(0, 300);
    const right = rect.mock.calls.slice(300);
    expect(left.some((call) => call[3] > 1)).toBe(true);
    expect(right.every((call) => call[1] === 112.5 && call[3] === 1)).toBe(true);
    expect(left).not.toEqual(right);
  });

  it('preserves every mono rectangle, including short-clip tail columns', () => {
    const buffer = audio(77);
    render(<SmallWaveform audioBuffer={buffer} />);
    expect(fill).toHaveBeenCalledTimes(1);
    expect(rect.mock.calls).toEqual(legacyRects(buffer, 300, 150));
  });

  it('computes once per buffer across markers, rerenders, resize and remount', () => {
    const buffer = audio(2049, 2);
    const builds = vi.spyOn(peakBuilder, 'buildPeakSummary');
    const reads = vi.spyOn(buffer, 'getChannelData');
    const { rerender, container, unmount } = render(<SmallWaveform audioBuffer={buffer} />);
    const summary = getPeakSummary(buffer);
    rerender(<SmallWaveform audioBuffer={buffer} inPoint={16} height={60} />);
    container.querySelector('canvas')!.width = 711;
    rerender(<SmallWaveform audioBuffer={buffer} inPoint={32} height={60} />);
    unmount();
    render(<SmallWaveform audioBuffer={buffer} />);
    expect(getPeakSummary(buffer)).toBe(summary);
    expect(builds).toHaveBeenCalledTimes(1);
    expect(builds).toHaveBeenCalledWith(buffer);
    // Two channel reads for the build, then two for each of the four draws.
    expect(reads).toHaveBeenCalledTimes(10);
    expect(summary.blockFrames).toBe(PEAK_BLOCK_FRAMES);
  });

  it.each([1, 44, 300, 750, 1440, 2053])('matches the old exact min/max at width %s', (width) => {
    const buffer = audio(2049);
    const summary = getPeakSummary(buffer);
    const step = Math.ceil(buffer.length / width);
    const expected = legacyRects(buffer, width, 44);
    const data = buffer.getChannelData(0);
    for (let pixel = 0; pixel < width; pixel++) {
      const peak = queryPeaks(summary.channels[0], pixel * step, (pixel + 1) * step, data);
      expect([pixel, (1 + peak.min) * 22, 1, Math.max(1, (peak.max - peak.min) * 22)]).toEqual(
        expected[pixel],
      );
    }
  });

  it('computes a fresh, different summary when a real trim replaces the buffer', () => {
    const original = audio();
    original.getChannelData(0).fill(0.75, 512);
    const before = getPeakSummary(original);
    const originalData = original.getChannelData(0);
    const builds = vi.spyOn(peakBuilder, 'buildPeakSummary');
    const trimmed = materializeSlice(original, { start: 0, end: 256 });
    expect(trimmed).not.toBe(original);
    const trimmedData = trimmed.getChannelData(0);
    const reads = vi.spyOn(trimmed, 'getChannelData');
    const after = getPeakSummary(trimmed);
    expect(after).not.toBe(before);
    expect(queryPeaks(before.channels[0], 0, original.length, originalData).max).toBe(0.75);
    expect(queryPeaks(after.channels[0], 0, trimmed.length, trimmedData).max).toBe(0.25);
    const view = render(<SmallWaveform audioBuffer={original} />);
    const originalDraw = [...rect.mock.calls];
    rect.mockClear();
    view.rerender(<SmallWaveform audioBuffer={trimmed} />);
    expect(rect.mock.calls).not.toEqual(originalDraw);
    expect(builds).toHaveBeenCalledTimes(1);
    expect(builds).toHaveBeenCalledWith(trimmed);
    expect(reads).toHaveBeenCalledTimes(2);
  });

  it('recomputes after normalization and renders original cached peaks after real history Undo', async () => {
    const original = audio();
    const builds = vi.spyOn(peakBuilder, 'buildPeakSummary');
    const originalData = original.getChannelData(0);
    const before = getPeakSummary(original);
    const normalized = await normalizeAudioBuffer(original, 0);
    expect(normalized).not.toBe(original);
    const normalizedData = normalized.getChannelData(0);
    const reads = vi.spyOn(normalized, 'getChannelData');
    const after = getPeakSummary(normalized);
    expect(after).not.toBe(before);
    expect(queryPeaks(after.channels[0], 0, normalized.length, normalizedData).max).toBe(1);
    expect(queryPeaks(before.channels[0], 0, original.length, originalData).max).toBe(0.25);
    const zone = { ...duplicateZone('undo.wav'), audioBuffer: original };
    let history = createHistory({ ...initialState, multisampleFiles: [zone] });
    const view = render(
      <SmallWaveform audioBuffer={history.present.multisampleFiles[0].audioBuffer} />,
    );
    const originalDraw = [...rect.mock.calls];
    history = reduceHistory(
      history,
      {
        type: 'UPDATE_MULTISAMPLE_FILE',
        payload: { index: 0, updates: { audioBuffer: normalized } },
      },
      appReducer,
    );
    rect.mockClear();
    view.rerender(<SmallWaveform audioBuffer={history.present.multisampleFiles[0].audioBuffer} />);
    const processedDraw = [...rect.mock.calls];
    expect(processedDraw).not.toEqual(originalDraw);
    expect(builds).toHaveBeenCalledTimes(2);
    history = reduceHistory(history, { type: 'UNDO' }, appReducer);
    expect(history.present.multisampleFiles[0].audioBuffer).toBe(original);
    rect.mockClear();
    view.rerender(<SmallWaveform audioBuffer={history.present.multisampleFiles[0].audioBuffer} />);
    expect(rect.mock.calls).toEqual(originalDraw);
    expect(rect.mock.calls).not.toEqual(processedDraw);
    expect(getPeakSummary(history.present.multisampleFiles[0].audioBuffer!)).toBe(before);
    expect(builds).toHaveBeenCalledTimes(2);
    expect(builds.mock.calls.filter(([buffer]) => buffer === original)).toHaveLength(1);
    expect(builds.mock.calls.filter(([buffer]) => buffer === normalized)).toHaveLength(1);
    expect(reads).toHaveBeenCalledTimes(2);
  });
});
