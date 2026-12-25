import { renderHook, act } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { useAudioPlayer } from '../../hooks/useAudioPlayer';

// Mock the audioContextManager
vi.mock('../../utils/audioContext', () => ({
  audioContextManager: {
    getAudioContext: vi.fn(),
    createOfflineContext: vi.fn(),
  },
}));

describe('useAudioPlayer', () => {
  type MockFunction = ReturnType<typeof vi.fn>;
  let mockAudioContext: {
    createBufferSource: MockFunction;
    createGain: MockFunction;
    createStereoPanner: MockFunction;
    destination: object;
    createBuffer: MockFunction;
    currentTime: number;
  };
  let mockSource: {
    buffer: AudioBuffer | null;
    playbackRate: { value: number };
    onended: (() => void) | null;
    loop: boolean;
    loopStart: number;
    loopEnd: number;
    connect: MockFunction;
    disconnect: MockFunction;
    start: MockFunction;
    stop: MockFunction;
  };
  let mockGainNode: {
    gain: typeof mockGainParam;
    connect: MockFunction;
    disconnect: MockFunction;
    context: { currentTime: number };
  };
  let mockPanNode: { pan: { value: number }; connect: MockFunction; disconnect: MockFunction };
  let mockGainParam: {
    value: number;
    setValueAtTime: MockFunction;
    linearRampToValueAtTime: MockFunction;
    exponentialRampToValueAtTime: MockFunction;
    setTargetAtTime: MockFunction;
    setValueCurveAtTime: MockFunction;
    cancelScheduledValues: MockFunction;
    automationRate: 'a-rate';
    defaultValue: number;
    maxValue: number;
    minValue: number;
    addEventListener: MockFunction;
    removeEventListener: MockFunction;
    dispatchEvent: MockFunction;
    cancelAndHoldAtTime: MockFunction;
  };

  beforeEach(async () => {
    // Mock timers
    vi.useFakeTimers();
    vi.spyOn(global, 'setTimeout');
    vi.spyOn(global, 'setInterval');
    // Create a more robust mock for AudioParam
    mockGainParam = {
      value: 1,
      setValueAtTime: vi.fn().mockReturnThis(),
      linearRampToValueAtTime: vi.fn().mockReturnThis(),
      exponentialRampToValueAtTime: vi.fn().mockReturnThis(),
      setTargetAtTime: vi.fn().mockReturnThis(),
      setValueCurveAtTime: vi.fn().mockReturnThis(),
      cancelScheduledValues: vi.fn().mockReturnThis(),
      automationRate: 'a-rate' as const,
      defaultValue: 1,
      maxValue: 1,
      minValue: 0,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      dispatchEvent: vi.fn(() => false),
      cancelAndHoldAtTime: vi.fn().mockReturnThis(),
    };

    // Create mock audio nodes
    mockSource = {
      buffer: null,
      playbackRate: { value: 1 },
      onended: null,
      loop: false,
      loopStart: 0,
      loopEnd: 0,
      connect: vi.fn(),
      disconnect: vi.fn(),
      start: vi.fn(),
      stop: vi.fn(),
    };

    mockGainNode = {
      gain: mockGainParam,
      connect: vi.fn(),
      disconnect: vi.fn(),
      context: {
        currentTime: 0,
      },
    };

    mockPanNode = {
      pan: { value: 0 },
      connect: vi.fn(),
      disconnect: vi.fn(),
    };

    mockAudioContext = {
      createBufferSource: vi.fn(() => mockSource),
      createGain: vi.fn(() => mockGainNode),
      createStereoPanner: vi.fn(() => mockPanNode),
      destination: {},
      createBuffer: vi.fn(),
      currentTime: 0,
    };

    // Mock the audioContextManager to return our mock context
    const { audioContextManager } = await import('../../utils/audioContext');
    vi.mocked(audioContextManager.getAudioContext).mockResolvedValue(
      mockAudioContext as unknown as AudioContext,
    );
  });

  afterEach(() => {
    vi.clearAllMocks();
    vi.useRealTimers();
  });

  it('should initialize with correct default state', () => {
    const { result } = renderHook(() => useAudioPlayer());

    expect(result.current.getState()).toEqual({
      isPlaying: false,
      currentTime: 0,
      duration: 0,
    });
  });

  it('should play audio buffer successfully', async () => {
    const { result } = renderHook(() => useAudioPlayer());

    const mockBuffer = {
      duration: 2.0,
      length: 88200, // 2 seconds at 44.1kHz
      sampleRate: 44100,
      numberOfChannels: 1,
      getChannelData: vi.fn(() => new Float32Array(88200)),
      copyFromChannel: vi.fn(),
      copyToChannel: vi.fn(),
    } as AudioBuffer;

    await act(async () => {
      const success = await result.current.play(mockBuffer);
      expect(success).toBe(true);
    });

    expect(mockAudioContext.createBufferSource).toHaveBeenCalled();
    expect(mockAudioContext.createGain).toHaveBeenCalled();
    expect(mockAudioContext.createStereoPanner).toHaveBeenCalled();
    expect(mockSource.connect).toHaveBeenCalledWith(mockGainNode);
    expect(mockGainNode.connect).toHaveBeenCalledWith(mockPanNode);
    expect(mockPanNode.connect).toHaveBeenCalledWith(mockAudioContext.destination);
    expect(mockSource.start).toHaveBeenCalledWith(0, 0, 2.0);
  });

  it('should play selection with correct timing', async () => {
    const { result } = renderHook(() => useAudioPlayer());

    const mockBuffer = {
      duration: 2.0,
      length: 88200,
      sampleRate: 44100,
      numberOfChannels: 1,
      getChannelData: vi.fn(() => new Float32Array(88200)),
      copyFromChannel: vi.fn(),
      copyToChannel: vi.fn(),
    } as AudioBuffer;

    const inFrame = 22050; // 0.5 seconds
    const outFrame = 44100; // 1.0 seconds

    await act(async () => {
      const success = await result.current.play(mockBuffer, { inFrame, outFrame });
      expect(success).toBe(true);
    });

    expect(mockSource.start).toHaveBeenCalledWith(0, 0.5, 0.5);
  });

  it('should stop current playback', async () => {
    const { result } = renderHook(() => useAudioPlayer());

    const mockBuffer = {
      duration: 2.0,
      length: 88200,
      sampleRate: 44100,
      numberOfChannels: 1,
      getChannelData: vi.fn(() => new Float32Array(88200)),
      copyFromChannel: vi.fn(),
      copyToChannel: vi.fn(),
    } as AudioBuffer;

    // Start playback
    await act(async () => {
      await result.current.play(mockBuffer);
    });

    // Stop playback
    act(() => {
      result.current.stop();
    });

    expect(mockSource.stop).toHaveBeenCalled();
    expect(mockGainNode.disconnect).toHaveBeenCalled();
    expect(mockPanNode.disconnect).toHaveBeenCalled();
  });

  it('keeps replacement playback owned when the old source ends late', async () => {
    const sourceA = {
      ...mockSource,
      playbackRate: { value: 1 },
      connect: vi.fn(),
      start: vi.fn(),
      stop: vi.fn(),
      onended: null,
    };
    const sourceB = {
      ...mockSource,
      playbackRate: { value: 1 },
      connect: vi.fn(),
      start: vi.fn(),
      stop: vi.fn(),
      onended: null,
    };
    const gainA = { ...mockGainNode, connect: vi.fn(), disconnect: vi.fn() },
      gainB = { ...mockGainNode, connect: vi.fn(), disconnect: vi.fn() };
    const panA = { ...mockPanNode, connect: vi.fn(), disconnect: vi.fn() },
      panB = { ...mockPanNode, connect: vi.fn(), disconnect: vi.fn() };
    mockAudioContext.createBufferSource.mockReturnValueOnce(sourceA).mockReturnValueOnce(sourceB);
    mockAudioContext.createGain.mockReturnValueOnce(gainA).mockReturnValueOnce(gainB);
    mockAudioContext.createStereoPanner.mockReturnValueOnce(panA).mockReturnValueOnce(panB);
    const buffer = {
      duration: 1,
      length: 44_100,
      sampleRate: 44_100,
      numberOfChannels: 1,
      getChannelData: vi.fn(() => new Float32Array(44_100)),
    } as unknown as AudioBuffer;
    const { result } = renderHook(() => useAudioPlayer());
    await act(async () => {
      await result.current.play(buffer);
    });
    const delayedEnd = sourceA.onended as unknown as () => void;
    await act(async () => {
      await result.current.play(buffer);
    });
    delayedEnd();
    expect(result.current.getState().isPlaying).toBe(true);
    act(() => result.current.stop());
    expect(sourceB.stop).toHaveBeenCalledTimes(1);
    expect(gainB.disconnect).toHaveBeenCalledTimes(1);
    expect(panB.disconnect).toHaveBeenCalledTimes(1);
  });

  it('should handle playback options correctly', async () => {
    const { result } = renderHook(() => useAudioPlayer());

    const mockBuffer = {
      duration: 2.0,
      length: 88200,
      sampleRate: 44100,
      numberOfChannels: 1,
      getChannelData: vi.fn(() => new Float32Array(88200)),
      copyFromChannel: vi.fn(),
      copyToChannel: vi.fn(),
    } as AudioBuffer;

    await act(async () => {
      await result.current.play(mockBuffer, {
        playbackRate: 2.0,
        gain: -6, // -6dB
        pan: 50, // 50% right
      });
    });

    expect(mockSource.playbackRate.value).toBe(2.0);
    expect(mockGainNode.gain.value).toBeCloseTo(0.5); // -6dB = 0.5 linear
    expect(mockPanNode.pan.value).toBe(0.5); // 50% = 0.5
  });

  // ADSR-specific tests
  describe('ADSR functionality', () => {
    const mockBuffer = {
      duration: 2.0,
      length: 88200,
      sampleRate: 44100,
      numberOfChannels: 1,
      getChannelData: vi.fn(() => new Float32Array(88200)),
      copyFromChannel: vi.fn(),
      copyToChannel: vi.fn(),
    } as AudioBuffer;

    const defaultADSR = {
      attack: 16384, // 50% = 7.5 seconds (exponential curve)
      decay: 16384, // 50% = 7.5 seconds (exponential curve)
      sustain: 16384, // 50% = 0.5 amplitude
      release: 16384, // 50% = 7.5 seconds (exponential curve)
    };

    // Test ADSR conversion logic directly
    it('should convert ADSR values to correct time ranges with exponential curves', () => {
      // We need to access the convertADSRValues function
      // Since it's private, we'll test it indirectly through the public API
      // For now, let's test the expected behavior based on the implementation

      // 50% values should map to 7.5 seconds (50%^2 * 30 seconds)
      expect(Math.pow(16384 / 32767, 2) * 30).toBeCloseTo(7.5, 1);

      // 100% values should map to 30 seconds
      expect(Math.pow(32767 / 32767, 2) * 30).toBeCloseTo(30, 1);

      // 0% values should map to 0 seconds
      expect(Math.pow(0 / 32767, 2) * 30).toBeCloseTo(0, 1);
    });

    it('starts a note when the audio clock advances while scheduling adjacent envelope segments', async () => {
      const { result } = renderHook(() => useAudioPlayer());
      let clock = 0;
      let curveEnd = -1;
      // Model native start-time clamping after an audio render quantum advances.
      mockGainParam.setValueAtTime.mockImplementation(() => {
        clock = 0.02;
        return mockGainParam;
      });
      mockGainParam.setValueCurveAtTime.mockImplementation((_values, start, duration) => {
        const actualStart = Math.max(start, clock);
        if (actualStart < curveEnd)
          throw new DOMException('Overlapping curves', 'NotSupportedError');
        curveEnd = actualStart + duration;
        return mockGainParam;
      });
      let note: string | null = null;
      await act(async () => {
        note = await result.current.playWithADSR(mockBuffer, 'clock-advance', {
          adsr: { attack: 500, decay: 6000, sustain: 16000, release: 1000 },
        });
      });
      expect(note).toBe('clock-advance');
      expect(mockSource.start).toHaveBeenCalledTimes(1);
    });

    it('should play with ADSR envelope', async () => {
      const { result } = renderHook(() => useAudioPlayer());

      await act(async () => {
        const noteId = await result.current.playWithADSR(mockBuffer, 'test-note-1', {
          adsr: defaultADSR,
          velocity: 127,
        });
        expect(noteId).toBe('test-note-1');
      });

      // Verify ADSR envelope was applied
      expect(mockGainParam.setValueAtTime).toHaveBeenCalledWith(0, 0);
      expect(mockGainParam.linearRampToValueAtTime).toHaveBeenCalled();

      // Verify the note is tracked
      expect(result.current.getActiveNotesCount()).toBe(1);
    });

    it('should handle polyphonic playback', async () => {
      const { result } = renderHook(() => useAudioPlayer());

      // Play first note
      await act(async () => {
        await result.current.playWithADSR(mockBuffer, 'note-1', {
          adsr: defaultADSR,
          playMode: 'poly',
        });
      });

      // Play second note (should both be active)
      await act(async () => {
        await result.current.playWithADSR(mockBuffer, 'note-2', {
          adsr: defaultADSR,
          playMode: 'poly',
        });
      });

      expect(result.current.getActiveNotesCount()).toBe(2);
    });

    it('does not let an old same-id ADSR source clean up its replacement', async () => {
      const sourceA = {
        ...mockSource,
        playbackRate: { value: 1 },
        connect: vi.fn(),
        start: vi.fn(),
        stop: vi.fn(),
        disconnect: vi.fn(),
        onended: null,
      };
      const sourceB = {
        ...mockSource,
        playbackRate: { value: 1 },
        connect: vi.fn(),
        start: vi.fn(),
        stop: vi.fn(),
        disconnect: vi.fn(),
        onended: null,
      };
      const gainA = { ...mockGainNode, connect: vi.fn(), disconnect: vi.fn() },
        gainB = { ...mockGainNode, connect: vi.fn(), disconnect: vi.fn() };
      const panA = { ...mockPanNode, connect: vi.fn(), disconnect: vi.fn() },
        panB = { ...mockPanNode, connect: vi.fn(), disconnect: vi.fn() };
      mockAudioContext.createBufferSource.mockReturnValueOnce(sourceA).mockReturnValueOnce(sourceB);
      mockAudioContext.createGain.mockReturnValueOnce(gainA).mockReturnValueOnce(gainB);
      mockAudioContext.createStereoPanner.mockReturnValueOnce(panA).mockReturnValueOnce(panB);
      const { result } = renderHook(() => useAudioPlayer());
      await act(async () => {
        await result.current.playWithADSR(mockBuffer, 'same-id');
      });
      const delayedEnd = sourceA.onended as unknown as () => void;
      await act(async () => {
        await result.current.playWithADSR(mockBuffer, 'same-id');
      });
      delayedEnd();
      expect(result.current.getActiveNotesCount()).toBe(1);
      act(() => result.current.stopAllNotes());
      expect(sourceB.stop).toHaveBeenCalledTimes(1);
      expect(sourceB.disconnect).toHaveBeenCalledTimes(1);
      expect(gainB.disconnect).toHaveBeenCalledTimes(1);
      expect(panB.disconnect).toHaveBeenCalledTimes(1);
    });

    it('keeps Firefox fade timers owned by each hook instance', async () => {
      const originalAgent = navigator.userAgent;
      Object.defineProperty(navigator, 'userAgent', { configurable: true, value: 'Firefox' });
      mockGainParam.setValueCurveAtTime.mockImplementation(() => {
        throw new Error('unsupported curve');
      });
      const first = renderHook(() => useAudioPlayer()),
        second = renderHook(() => useAudioPlayer());
      const options = {
        loopEnabled: true,
        loopOnRelease: true,
        adsr: { attack: 0, decay: 0, sustain: 32767, release: 16384 },
      };
      await act(async () => {
        await first.result.current.playWithADSR(mockBuffer, 'first', options);
        await second.result.current.playWithADSR(mockBuffer, 'second', options);
      });
      act(() => {
        first.result.current.releaseNote('first');
        second.result.current.releaseNote('second');
      });
      first.unmount();
      act(() => vi.advanceTimersByTime(31_000));
      expect(second.result.current.getActiveNotesCount()).toBe(0);
      second.unmount();
      Object.defineProperty(navigator, 'userAgent', { configurable: true, value: originalAgent });
    });

    it('should handle mono mode correctly', async () => {
      const { result } = renderHook(() => useAudioPlayer());

      // Play first note
      await act(async () => {
        await result.current.playWithADSR(mockBuffer, 'note-1', {
          adsr: defaultADSR,
          playMode: 'mono',
        });
      });

      // Play second note (should stop first)
      await act(async () => {
        await result.current.playWithADSR(mockBuffer, 'note-2', {
          adsr: defaultADSR,
          playMode: 'mono',
        });
      });

      // In mono mode, only one note should be active
      expect(result.current.getActiveNotesCount()).toBe(1);
    });

    it('should handle legato mode correctly', async () => {
      const { result } = renderHook(() => useAudioPlayer());

      // Play first note
      await act(async () => {
        await result.current.playWithADSR(mockBuffer, 'note-1', {
          adsr: defaultADSR,
          playMode: 'legato',
        });
      });

      // Play second note in legato mode (should update existing note)
      await act(async () => {
        const noteId = await result.current.playWithADSR(mockBuffer, 'note-2', {
          adsr: defaultADSR,
          playMode: 'legato',
          playbackRate: 2.0, // Different pitch
        });
        expect(noteId).toBe('note-2');
      });

      // Should still have only one active note
      expect(result.current.getActiveNotesCount()).toBe(1);
    });

    it('should release notes correctly', async () => {
      const { result } = renderHook(() => useAudioPlayer());

      // Play a note
      await act(async () => {
        await result.current.playWithADSR(mockBuffer, 'test-note', {
          adsr: defaultADSR,
        });
      });

      expect(result.current.getActiveNotesCount()).toBe(1);

      // Release the note
      act(() => {
        result.current.releaseNote('test-note');
      });

      // Note should be in release phase (still counted as active during release)
      expect(result.current.getActiveNotesCount()).toBe(1);

      // Verify release was called
      expect(mockGainParam.setValueCurveAtTime).toHaveBeenCalled();
    });

    it('should release all notes', async () => {
      const { result } = renderHook(() => useAudioPlayer());

      // Play multiple notes
      await act(async () => {
        await result.current.playWithADSR(mockBuffer, 'note-1', { adsr: defaultADSR });
        await result.current.playWithADSR(mockBuffer, 'note-2', { adsr: defaultADSR });
      });

      expect(result.current.getActiveNotesCount()).toBe(2);

      // Release all notes
      act(() => {
        result.current.releaseAllNotes();
      });

      // All notes should be in release phase (still counted as active)
      expect(result.current.getActiveNotesCount()).toBe(2);

      // Verify release was called multiple times
      expect(mockGainParam.setValueCurveAtTime).toHaveBeenCalled();
    });

    it('should convert ADSR values to correct time ranges', async () => {
      const { result } = renderHook(() => useAudioPlayer());

      const maxADSR = {
        attack: 32767, // 100% = 30 seconds (exponential curve)
        decay: 32767, // 100% = 30 seconds (exponential curve)
        sustain: 32767, // 100% = 1.0 amplitude
        release: 32767, // 100% = 30 seconds (exponential curve)
      };

      await act(async () => {
        await result.current.playWithADSR(mockBuffer, 'test-note', {
          adsr: maxADSR,
        });
      });

      // Attack ends on full level at 30 seconds, decay at 60.
      expect(mockGainParam.setValueAtTime).toHaveBeenCalledWith(0, 0);
      expect(mockGainParam.linearRampToValueAtTime.mock.calls[49]).toEqual([1, 30]);
      expect(mockGainParam.linearRampToValueAtTime.mock.calls[99]).toEqual([1, 60]);
      expect(mockGainParam.setValueAtTime).toHaveBeenCalledWith(1, 60);
    });

    it('should handle velocity scaling correctly', async () => {
      const { result } = renderHook(() => useAudioPlayer());

      await act(async () => {
        await result.current.playWithADSR(mockBuffer, 'test-note', {
          adsr: defaultADSR,
          velocity: 64, // 50% velocity
        });
      });

      const peak = 64 / 127;
      const attackEnd = Math.pow(defaultADSR.attack / 32767, 2) * 30;
      expect(mockGainParam.linearRampToValueAtTime.mock.calls[49]).toEqual([
        Math.fround(peak),
        attackEnd,
      ]);
      expect(mockGainParam.setValueAtTime).toHaveBeenCalledWith(
        (peak * defaultADSR.sustain) / 32767,
        attackEnd * 2,
      );
    });

    it.each([-6, 6])(
      'combines %s dB gain with velocity in the ADSR envelope and release',
      async (gain) => {
        const { result } = renderHook(() => useAudioPlayer());
        const expectedPeak = (64 / 127) * Math.pow(10, gain / 20);
        await act(async () => {
          await result.current.playWithADSR(mockBuffer, `gain-${gain}`, {
            adsr: { attack: 0, decay: 0, sustain: 32767, release: 16384 },
            velocity: 64,
            gain,
          });
        });
        expect(mockGainParam.setValueAtTime).toHaveBeenCalledWith(expectedPeak, 0);
        mockGainParam.value = expectedPeak;
        act(() => result.current.releaseNote(`gain-${gain}`));
        const releaseCurve = mockGainParam.setValueCurveAtTime.mock.calls.at(
          -1,
        )?.[0] as Float32Array;
        expect(releaseCurve[0]).toBeCloseTo(expectedPeak, 5);
      },
    );

    it('should handle zero ADSR values', async () => {
      const { result } = renderHook(() => useAudioPlayer());

      const zeroADSR = {
        attack: 0,
        decay: 0,
        sustain: 0,
        release: 0,
      };

      await act(async () => {
        await result.current.playWithADSR(mockBuffer, 'test-note', {
          adsr: zeroADSR,
        });
      });

      // Verify zero values are handled correctly
      expect(mockGainParam.setValueAtTime).toHaveBeenCalledWith(0, 0);
      expect(mockGainParam.setValueAtTime).toHaveBeenCalledWith(0, 0); // Instant attack to 0
    });

    it('should track active notes correctly', async () => {
      const { result } = renderHook(() => useAudioPlayer());

      expect(result.current.getActiveNotesCount()).toBe(0);

      // Play a note
      await act(async () => {
        await result.current.playWithADSR(mockBuffer, 'note-1', { adsr: defaultADSR });
      });

      expect(result.current.getActiveNotesCount()).toBe(1);

      // Play another note
      await act(async () => {
        await result.current.playWithADSR(mockBuffer, 'note-2', { adsr: defaultADSR });
      });

      expect(result.current.getActiveNotesCount()).toBe(2);

      // Release one note
      act(() => {
        result.current.releaseNote('note-1');
      });

      // Should still have 2 notes (one in release phase)
      expect(result.current.getActiveNotesCount()).toBe(2);
    });

    // Test pattern matching for note release
    it('should release notes using pattern matching', async () => {
      // We need to access the internal activeNotesRef to simulate notes
      // Since we can't directly access it, we'll test the pattern matching logic
      // by creating a simple test that verifies the pattern matching behavior

      // Test pattern matching with wildcard
      const patternWithWildcard = 'multisample-60-*';
      const patternWithoutWildcard = 'multisample-60-';

      // These patterns should be detected as pattern matches
      expect(patternWithWildcard.includes('*')).toBe(true);
      expect(patternWithoutWildcard.endsWith('-')).toBe(true);

      // Test pattern extraction
      const extractedPattern1 = patternWithWildcard.replace('*', '').replace(/-$/, '');
      const extractedPattern2 = patternWithoutWildcard.replace('*', '').replace(/-$/, '');

      expect(extractedPattern1).toBe('multisample-60');
      expect(extractedPattern2).toBe('multisample-60');

      // Test that the pattern would match actual noteIds
      const actualNoteId1 = 'multisample-60-1234567890';
      const actualNoteId2 = 'multisample-60-9876543210';

      expect(actualNoteId1.startsWith(extractedPattern1)).toBe(true);
      expect(actualNoteId2.startsWith(extractedPattern2)).toBe(true);

      // Test that it wouldn't match different patterns
      const differentNoteId = 'multisample-61-1234567890';
      expect(differentNoteId.startsWith(extractedPattern1)).toBe(false);

      // Test that the fallback pattern from MultisampleTool would work
      const fallbackPattern = 'multisample-60-';
      const extractedFallbackPattern = fallbackPattern.replace('*', '').replace(/-$/, '');
      expect(extractedFallbackPattern).toBe('multisample-60');
      expect(actualNoteId1.startsWith(extractedFallbackPattern)).toBe(true);
    });

    // Test instant release behavior
    it('should handle instant release (0% release time) correctly', () => {
      // Test that 0% release time converts to 0 seconds
      const zeroReleaseADSR = {
        attack: 0,
        decay: 0,
        sustain: 32767,
        release: 0, // 0% = instant release
      };

      // Calculate what the release time should be
      const releasePercent = zeroReleaseADSR.release / 32767;
      const expectedReleaseTime = Math.pow(releasePercent, 2) * 30;

      expect(expectedReleaseTime).toBe(0);

      // Test that the pattern matching would work for instant release
      const instantReleasePattern = 'multisample-60-';
      const extractedPattern = instantReleasePattern.replace('*', '').replace(/-$/, '');
      expect(extractedPattern).toBe('multisample-60');

      // This pattern should match actual noteIds
      const actualNoteId = 'multisample-60-1234567890';
      expect(actualNoteId.startsWith(extractedPattern)).toBe(true);
    });

    it('should handle loop on release correctly with proper cleanup', async () => {
      const { result } = renderHook(() => useAudioPlayer());

      const adsrWithRelease = {
        attack: 0,
        decay: 0,
        sustain: 32767,
        release: 16383, // 50% release time
      };

      await act(async () => {
        await result.current.playWithADSR(mockBuffer, 'test-note', {
          adsr: adsrWithRelease,
          loopOnRelease: true,
        });
      });

      expect(result.current.getActiveNotesCount()).toBe(1);

      // Release the note with loop on release
      act(() => {
        result.current.releaseNote('test-note');
      });

      // "Loop forever" is only meaningful when looping is enabled. The
      // continuation flag must never create a loop by itself.
      expect(mockSource.loop).toBe(false);

      // The note should remain active during the release phase
      // The gain should fade to zero but the source should continue looping
      expect(result.current.getActiveNotesCount()).toBe(1);

      // Verify that either the release curve was applied OR the fallback mechanism was used
      // In test environment, setValueCurveAtTime might not be available, triggering fallback
      const setValueCurveAtTimeCalled = mockGainParam.setValueCurveAtTime.mock.calls.length > 0;
      const setIntervalCalled = vi.mocked(setInterval).mock.calls.length > 0;

      expect(setValueCurveAtTimeCalled || setIntervalCalled).toBe(true);

      // Verify that a cleanup timer was scheduled
      expect(setTimeout).toHaveBeenCalledWith(expect.any(Function), expect.any(Number));
    });

    it('should handle loop on release with loop enabled correctly', async () => {
      const { result } = renderHook(() => useAudioPlayer());

      const adsrWithRelease = {
        attack: 0,
        decay: 0,
        sustain: 32767,
        release: 16383, // 50% release time
      };

      await act(async () => {
        await result.current.playWithADSR(mockBuffer, 'test-note', {
          adsr: adsrWithRelease,
          loopEnabled: true,
          loopOnRelease: true,
          loopStart: 0.5,
          loopEnd: 1.0,
        });
      });

      expect(result.current.getActiveNotesCount()).toBe(1);

      // Release the note with loop on release
      act(() => {
        result.current.releaseNote('test-note');
      });

      // The note should remain active during the release phase
      expect(result.current.getActiveNotesCount()).toBe(1);

      // Verify that either the release curve was applied OR the fallback mechanism was used
      // In test environment, setValueCurveAtTime might not be available, triggering fallback
      const setValueCurveAtTimeCalled = mockGainParam.setValueCurveAtTime.mock.calls.length > 0;
      const setIntervalCalled = vi.mocked(setInterval).mock.calls.length > 0;

      expect(setValueCurveAtTimeCalled || setIntervalCalled).toBe(true);

      // The source should not be stopped for loop on release
      expect(mockSource.stop).not.toHaveBeenCalled();
    });

    it('accepts a one-frame loop instead of imposing a 0.1 second minimum', async () => {
      const { result } = renderHook(() => useAudioPlayer());
      const oneFrame = 1 / mockBuffer.sampleRate;
      await act(async () => {
        await result.current.playWithADSR(mockBuffer, 'one-frame', {
          loopEnabled: true,
          loopStart: 0,
          loopEnd: oneFrame,
        });
      });
      expect(mockSource.loop).toBe(true);
      expect(mockSource.loopStart).toBe(0);
      expect(mockSource.loopEnd).toBe(oneFrame);
    });

    it('does not start an ADSR source when its owner aborts during context acquisition', async () => {
      const { audioContextManager } = await import('../../utils/audioContext');
      let resolveContext: (context: AudioContext) => void = () => {};
      vi.mocked(audioContextManager.getAudioContext).mockReturnValueOnce(
        new Promise((resolve) => {
          resolveContext = resolve;
        }),
      );
      const controller = new AbortController();
      const { result } = renderHook(() => useAudioPlayer());
      let playback: Promise<string | null>;
      act(() => {
        playback = result.current.playWithADSR(mockBuffer, 'owned-preview', {
          signal: controller.signal,
        });
      });
      controller.abort();
      resolveContext(mockAudioContext as unknown as AudioContext);
      await act(async () => {
        expect(await playback!).toBeNull();
      });
      expect(mockAudioContext.createBufferSource).not.toHaveBeenCalled();
      expect(mockSource.start).not.toHaveBeenCalled();
    });

    it.each(['stopAllNotes', 'unmount'] as const)(
      'starts none of the notes that wait for the audio device after %s',
      async (how) => {
        const { audioContextManager } = await import('../../utils/audioContext');
        let resolveContext!: (context: AudioContext) => void;
        vi.mocked(audioContextManager.getAudioContext).mockReturnValue(
          new Promise((resolve) => {
            resolveContext = resolve;
          }),
        );
        const { result, unmount } = renderHook(() => useAudioPlayer());
        const waiting = [
          result.current.playWithADSR(mockBuffer, 'first'),
          result.current.playWithADSR(mockBuffer, 'second'),
        ];
        act(how === 'unmount' ? unmount : result.current.stopAllNotes);
        const later = how === 'unmount' ? [] : [result.current.playWithADSR(mockBuffer, 'third')];
        resolveContext(mockAudioContext as unknown as AudioContext);
        await act(async () => {
          expect(await Promise.all(waiting)).toEqual([null, null]);
          expect(await Promise.all(later)).toEqual(later.length ? ['third'] : []);
        });
        expect(mockSource.start).toHaveBeenCalledTimes(later.length);
      },
    );

    it('tells a sound that was replaced before it started from one that could not start', async () => {
      const { audioContextManager } = await import('../../utils/audioContext');
      const { result } = renderHook(() => useAudioPlayer());
      await act(async () => {
        const replaced = result.current.play(mockBuffer);
        expect(await result.current.play(mockBuffer)).toBe(true);
        expect(await replaced).toBeNull();
      });
      const error = vi.spyOn(console, 'error').mockImplementation(() => {});
      vi.mocked(audioContextManager.getAudioContext).mockRejectedValue(new Error('no device'));
      await act(async () => {
        const replaced = result.current.play(mockBuffer);
        expect(await result.current.play(mockBuffer)).toBe(false);
        expect(await replaced).toBeNull();
      });
      error.mockRestore();
    });

    it('reverses a copied buffer and reports natural completion without mutating source', async () => {
      const { result } = renderHook(() => useAudioPlayer());
      const original = new Float32Array([1, 2, 3, 4]);
      const reversedData = new Float32Array(3);
      const reversed = {
        duration: 3 / 100,
        length: 3,
        sampleRate: 100,
        numberOfChannels: 1,
        getChannelData: vi.fn(() => reversedData),
      } as unknown as AudioBuffer;
      mockAudioContext.createBuffer.mockReturnValue(reversed);
      const sourceBuffer = {
        duration: 4 / 100,
        length: 4,
        sampleRate: 100,
        numberOfChannels: 1,
        getChannelData: vi.fn(() => original),
      } as unknown as AudioBuffer;
      const onEnded = vi.fn();

      await act(async () => {
        await result.current.playWithADSR(sourceBuffer, 'reverse', {
          reverse: true,
          inFrame: 1,
          outFrame: 4,
          onEnded,
        });
      });
      expect(Array.from(original)).toEqual([1, 2, 3, 4]);
      expect(Array.from(reversed.getChannelData(0))).toEqual([4, 3, 2]);
      expect(mockSource.start).toHaveBeenCalledWith(0, 0, 0.03);
      mockSource.onended?.();
      expect(onEnded).toHaveBeenCalledTimes(1);
    });

    it.each([
      { reverse: false, expected: [2, 3, 4, 5, 6], loopStart: 0.1, loopEnd: 0.3 },
      { reverse: true, expected: [6, 5, 4, 3, 2], loopStart: 0.2, loopEnd: 0.4 },
    ])(
      'bounds a released trimmed voice to its selected tail with reverse=$reverse',
      async ({ reverse, expected, loopStart, loopEnd }) => {
        const { result } = renderHook(() => useAudioPlayer());
        const original = new Float32Array([0, 1, 2, 3, 4, 5, 6, 7, 8, 9]);
        mockAudioContext.createBuffer.mockImplementation(
          (_channels: number, length: number, sampleRate: number) => {
            const data = new Float32Array(length);
            return {
              duration: length / sampleRate,
              length,
              sampleRate,
              numberOfChannels: 1,
              getChannelData: vi.fn(() => data),
            } as unknown as AudioBuffer;
          },
        );
        const sourceBuffer = {
          duration: 1,
          length: 10,
          sampleRate: 10,
          numberOfChannels: 1,
          getChannelData: vi.fn(() => original),
        } as unknown as AudioBuffer;
        await act(async () => {
          await result.current.playWithADSR(sourceBuffer, 'trimmed', {
            inFrame: 2,
            outFrame: 7,
            loopEnabled: true,
            loopOnRelease: false,
            loopStart: 0.3,
            loopEnd: 0.5,
            reverse,
            adsr: { attack: 0, decay: 0, sustain: 32767, release: 32767 },
          });
        });
        expect(Array.from(mockSource.buffer!.getChannelData(0))).toEqual(expected);
        expect(mockSource.loopStart).toBeCloseTo(loopStart);
        expect(mockSource.loopEnd).toBeCloseTo(loopEnd);
        act(() => result.current.releaseNote('trimmed'));
        expect(mockSource.loop).toBe(false);
        expect(mockSource.buffer!.length).toBe(5);
        expect(Array.from(original)).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8, 9]);
      },
    );

    describe('a voice that ends by itself', () => {
      const SECOND = 5982; // 0-32767, so that the release takes one second
      const tail = { attack: 0, decay: 0, sustain: 32767, release: SECOND };
      const sources: Array<typeof mockSource> = [];
      const setAgent = (value: string) =>
        Object.defineProperty(navigator, 'userAgent', { configurable: true, value });
      const agent = navigator.userAgent;
      beforeEach(() => {
        sources.length = 0;
        mockAudioContext.createBufferSource.mockImplementation(() => {
          const source = { ...mockSource, playbackRate: { value: 1 }, stop: vi.fn() };
          sources.push(source);
          return source;
        });
      });
      afterEach(() => setAgent(agent));
      const start = async (options: object, id = 'voice') => {
        const onEnded = vi.fn();
        const { result, unmount } = renderHook(() => useAudioPlayer());
        const play = (more: object = {}, noteId = id) =>
          act(async () => {
            await result.current.playWithADSR(mockBuffer, noteId, {
              adsr: tail,
              ...options,
              ...more,
            });
          });
        await play({ onEnded });
        return { onEnded, play, player: result.current, unmount };
      };
      const wait = (ms: number) => act(() => vi.advanceTimersByTime(ms));

      it.each([
        ['a loop that goes on through its release', { loopEnabled: true, loopOnRelease: true }, ''],
        ['the same in Firefox', { loopEnabled: true, loopOnRelease: true }, 'Firefox'],
        ['a loop that is left on release', { loopEnabled: true }, ''],
        ['a sample that is longer than its release', {}, ''],
      ])('says once that it is gone: %s', async (_name, options, userAgent) => {
        if (userAgent) setAgent(userAgent);
        const { onEnded, player } = await start(options);
        act(() => player.releaseNote('voice'));
        wait(900);
        expect(onEnded).not.toHaveBeenCalled();
        const late = sources[0].onended;
        wait(300);
        expect(onEnded).toHaveBeenCalledTimes(1);
        // The browser may still report the end of a source that was cut.
        late?.();
        wait(60_000);
        expect(onEnded).toHaveBeenCalledTimes(1);
      });

      it.each([
        ['without a loop', {}],
        ['with a loop that goes on', { loopEnabled: true, loopOnRelease: true }],
      ])('says so once when the release takes no time, %s', async (_name, options) => {
        const { onEnded, player } = await start({ ...options, adsr: { ...tail, release: 0 } });
        act(() => player.releaseNote('voice'));
        wait(60_000);
        expect(onEnded).toHaveBeenCalledTimes(1);
      });

      it('says so once when the sample runs out during the release', async () => {
        const { onEnded, player } = await start({});
        act(() => player.releaseNote('voice'));
        sources[0].onended?.();
        expect(onEnded).toHaveBeenCalledTimes(1);
        wait(60_000);
        expect(onEnded).toHaveBeenCalledTimes(1);
      });

      it.each(['while it plays', 'during its release'])(
        'says nothing when its owner stops it %s',
        async (when) => {
          const { onEnded, player } = await start({ loopEnabled: true, loopOnRelease: true });
          if (when === 'during its release') act(() => player.releaseNote('voice'));
          act(() => player.releaseNote('voice', true));
          wait(60_000);
          expect(onEnded).not.toHaveBeenCalled();
        },
      );

      it('says nothing when a new mono voice replaces it, or when the page is left', async () => {
        const first = await start({ playMode: 'mono' });
        act(() => first.player.releaseNote('voice'));
        const newer = vi.fn();
        await first.play({ onEnded: newer }, 'newer');
        wait(60_000);
        expect(first.onEnded).not.toHaveBeenCalled();
        expect(newer).not.toHaveBeenCalled();
        first.unmount();
        wait(60_000);
        expect(newer).not.toHaveBeenCalled();
      });

      it('leaves a newer voice with the same name alone, and says nothing', async () => {
        const { onEnded, play, player } = await start({ loopEnabled: true, loopOnRelease: true });
        act(() => player.releaseNote('voice'));
        const newer = vi.fn();
        await play({ onEnded: newer });
        wait(60_000);
        expect(onEnded).not.toHaveBeenCalled();
        // It still clears up after itself.
        expect(sources[0].stop).toHaveBeenCalled();
        expect(sources[0].disconnect).toHaveBeenCalled();
        expect(newer).not.toHaveBeenCalled();
        expect(sources[1].stop).not.toHaveBeenCalled();
        expect(player.getActiveNotesCount()).toBe(1);
      });

      it.each(['while it plays', 'during its release'])(
        'says nothing when its sample runs out %s, after a voice with the same name took over',
        async (when) => {
          const { onEnded, play, player } = await start({});
          if (when === 'during its release') act(() => player.releaseNote('voice'));
          const newer = vi.fn();
          await play({ onEnded: newer });
          sources[0].onended?.();
          wait(60_000);
          expect(onEnded).not.toHaveBeenCalled();
          expect(sources[0].disconnect).toHaveBeenCalled();
          expect(newer).not.toHaveBeenCalled();
          expect(player.getActiveNotesCount()).toBe(1);
          sources[1].onended?.();
          expect(newer).toHaveBeenCalledTimes(1);
        },
      );
    });

    const steps = (values: number[]) => values.slice(1).map((value, i) => value - values[i]);

    describe('envelope curves', () => {
      const ramps = () =>
        mockGainParam.linearRampToValueAtTime.mock.calls.map(([value]) => value as number);

      it('rises to exactly full level and falls to exactly the sustain level', async () => {
        const { result } = renderHook(() => useAudioPlayer());
        await act(async () => {
          await result.current.playWithADSR(mockBuffer, 'curves', { adsr: defaultADSR });
        });
        const attack = [0, ...ramps().slice(0, 50)];
        const decay = [1, ...ramps().slice(50)];
        const sustain = Math.fround(defaultADSR.sustain / 32767);
        expect(attack.at(-1)).toBe(1);
        expect(decay.at(-1)).toBe(sustain);
        expect(steps(attack).every((step) => step > 0)).toBe(true);
        expect(steps(decay).every((step) => step < 0)).toBe(true);
        // Still the same bend: fast at first, then slower.
        expect(attack[25]).toBeCloseTo((1 - Math.exp(-0.75)) / (1 - Math.exp(-1.5)), 6);
      });

      it.each([true, false])(
        'falls from the present level to exactly zero, loopOnRelease=%s',
        async (loopOnRelease) => {
          const { result } = renderHook(() => useAudioPlayer());
          await act(async () => {
            await result.current.playWithADSR(mockBuffer, 'release', {
              adsr: defaultADSR,
              loopEnabled: true,
              loopOnRelease,
            });
          });
          mockGainParam.value = 0.37;
          act(() => result.current.releaseNote('release'));
          const [curve] = mockGainParam.setValueCurveAtTime.mock.calls.at(-1) as [number[]];
          expect(curve[0]).toBe(0.37);
          expect(curve.at(-1)).toBe(0);
          expect(steps(curve).every((step) => step < 0)).toBe(true);
        },
      );

      it('fades to exactly zero in Firefox, and does not raise a silent voice', async () => {
        const agent = navigator.userAgent;
        Object.defineProperty(navigator, 'userAgent', { configurable: true, value: 'Firefox' });
        try {
          for (const level of [0.5, 0]) {
            const { result } = renderHook(() => useAudioPlayer());
            await act(async () => {
              await result.current.playWithADSR(mockBuffer, 'fade', {
                adsr: { attack: 0, decay: 0, sustain: 32767, release: 5982 },
                loopEnabled: true,
                loopOnRelease: true,
              });
            });
            const heard = [level];
            const context = mockGainNode.context;
            Object.defineProperty(mockGainNode, 'gain', {
              configurable: true,
              value: {
                ...mockGainParam,
                get value() {
                  return heard.at(-1)!;
                },
                set value(value: number) {
                  heard.push(value);
                },
              },
            });
            mockGainNode.context = context;
            act(() => result.current.releaseNote('fade'));
            act(() => vi.advanceTimersByTime(1300));
            expect(heard.at(-1)).toBe(0);
            expect(Math.max(...heard)).toBe(level);
            expect(steps(heard).every((step) => step <= 0)).toBe(true);
            // The last step is no larger than the first.
            const changes = steps(heard).map(Math.abs);
            expect(changes.at(-1)).toBeLessThanOrEqual(changes[0]);
          }
        } finally {
          Object.defineProperty(navigator, 'userAgent', { configurable: true, value: agent });
        }
      });
    });

    describe('a release that reaches the audio thread late', () => {
      const BLOCK = 128 / 44100;
      const SECOND = 5982;
      type Event = { time: number; value: number; ramp?: true; curve?: number[]; length?: number };
      type Command = (events: Event[]) => Event[];

      /** The page and the audio thread have one clock, but each command arrives `delay` later. */
      const lateGain = (now: () => number, delay: number) => {
        const sent: Array<{ at: number; command: Command }> = [];
        const send = (command: Command) => sent.push({ at: now() + delay, command });
        const add = (event: Event) => send((events) => [...events, event]);
        const levelAt = (time: number, isLate: boolean) => {
          const events = sent
              .filter(({ at }) => !isLate || at <= time)
              .reduce<Event[]>((list, { command }) => command(list), []),
            due = events.filter((event) => event.time <= time),
            last = due.at(-1),
            next = events[due.length];
          if (!last) return 0;
          if (last.curve) {
            const place = Math.min(1, (time - last.time) / last.length!) * (last.curve.length - 1),
              index = Math.min(Math.floor(place), last.curve.length - 2),
              from = last.curve[index];
            return from + (last.curve[index + 1] - from) * (place - index);
          }
          if (!next?.ramp) return last.value;
          const part = (time - last.time) / (next.time - last.time);
          return last.value + (next.value - last.value) * part;
        };
        return {
          heard: () => levelAt(now(), true),
          param: {
            get value() {
              return levelAt(now(), false);
            },
            setValueAtTime: (value: number, time: number) => add({ time, value }),
            linearRampToValueAtTime: (value: number, time: number) =>
              add({ time, value, ramp: true }),
            setValueCurveAtTime: (curve: number[], time: number, length: number) =>
              add({ time, value: curve[0], curve, length }),
            cancelScheduledValues: (from: number) =>
              send((events) => events.filter(({ time }) => time < from)),
          },
        };
      };

      it.each(
        [true, false].flatMap((loopOnRelease) =>
          [
            { when: 'in the attack', attack: SECOND, decay: SECOND, wait: 400 },
            { when: 'in a short attack', attack: SECOND / 4, decay: SECOND, wait: 30 },
            { when: 'at the peak', attack: SECOND / 4, decay: SECOND, wait: 60 },
            { when: 'in the decay', attack: 0, decay: SECOND, wait: 300 },
            { when: 'while it is held', attack: 0, decay: 0, wait: 300 },
          ].flatMap((envelope) =>
            [0, 1, 3].map((blocks) => ({ ...envelope, loopOnRelease, blocks })),
          ),
        ),
      )(
        'has no jump and is not cut: $when, $blocks blocks late, loopOnRelease=$loopOnRelease',
        async ({ attack, decay, wait, loopOnRelease, blocks }) => {
          let now = 0;
          const { heard, param } = lateGain(() => now, blocks * BLOCK);
          const context = {
            get currentTime() {
              return now;
            },
          };
          mockAudioContext.createGain.mockReturnValue({ ...mockGainNode, gain: param, context });
          const { result } = renderHook(() => useAudioPlayer());
          await act(async () => {
            await result.current.playWithADSR(mockBuffer, 'pad', {
              adsr: { attack, decay, sustain: 16384, release: SECOND / 2 },
              loopEnabled: true,
              loopOnRelease,
            });
          });
          let atCleanup: number | undefined;
          mockSource.disconnect.mockImplementation(() => (atCleanup ??= heard()));
          const levels: number[] = [];
          const pass = (ms: number) => {
            for (let step = 0; step < ms; step += 1) {
              now += 0.001;
              vi.advanceTimersByTime(1);
              levels.push(heard());
            }
          };
          pass(wait);
          const letGo = levels.length - 1;
          act(() => result.current.releaseNote('pad'));
          pass(350);
          const changes = steps(levels.slice(letGo));
          // The steepest part of either curve: the attack at its begin, the release likewise.
          const attackStep = attack ? 1.94 / ((attack / SECOND) ** 2 * 1000) : 0;
          const releaseStep = (2.32 * Math.max(...levels.slice(letGo))) / 250;
          expect(Math.min(...changes)).toBeGreaterThan(-1.1 * releaseStep);
          expect(Math.max(...changes)).toBeLessThanOrEqual(1.1 * attackStep);
          // The start of the fade is not to be heard as a delay, and from there it only falls.
          expect(changes.slice(12).every((change) => change <= 0)).toBe(true);
          expect(changes[12]).toBeLessThan(0);
          expect(atCleanup).toBe(0);
        },
      );
    });

    describe('a release in Firefox while the envelope is still moving', () => {
      const agent = navigator.userAgent;
      afterEach(() =>
        Object.defineProperty(navigator, 'userAgent', { configurable: true, value: agent }),
      );

      /** A gain that follows its schedule, as browsers do: also after its value is written. */
      const automatedGain = (now: () => number) => {
        let events: Array<{ ramp: boolean; time: number; value: number }> = [];
        const add = (ramp: boolean, value: number, time: number) => {
          events = [...events, { ramp, time, value }].sort((a, b) => a.time - b.time);
        };
        return {
          pending: () => events.filter(({ time }) => time > now()).length,
          param: {
            get value() {
              const next = events.findIndex(({ time }) => time > now());
              const last = events.at(next === -1 ? -1 : next - 1)!;
              if (next < 1 || !events[next].ramp) return last.value;
              const { time, value } = events[next];
              const part = (now() - last.time) / (time - last.time);
              return last.value + (value - last.value) * part;
            },
            set value(value: number) {
              add(false, value, now());
            },
            setValueAtTime: (value: number, time: number) => add(false, value, time),
            linearRampToValueAtTime: (value: number, time: number) => add(true, value, time),
            cancelScheduledValues: (from: number) => {
              events = events.filter(({ time }) => time < from);
            },
            setValueCurveAtTime: () => {
              throw new DOMException('Not here', 'NotSupportedError');
            },
          },
        };
      };

      // 5982 is one second: up in the first, down to half in the second.
      it.each([
        ['the attack', true, 0.2],
        ['the decay', true, 1.3],
        ['the attack, without curves and with the loop left', false, 0.2],
        ['the decay, without curves and with the loop left', false, 1.3],
      ])('fades to silence and stays there: %s', async (_name, loopOnRelease, seconds) => {
        Object.defineProperty(navigator, 'userAgent', { configurable: true, value: 'Firefox' });
        let now = 0;
        const { pending, param } = automatedGain(() => now);
        const context = {
          get currentTime() {
            return now;
          },
        };
        mockAudioContext.createGain.mockReturnValue({ ...mockGainNode, gain: param, context });
        const { result } = renderHook(() => useAudioPlayer());
        await act(async () => {
          await result.current.playWithADSR(mockBuffer, 'pad', {
            adsr: { attack: 5982, decay: 5982, sustain: 16384, release: 5982 },
            loopEnabled: true,
            loopOnRelease,
          });
        });
        const atCleanup: Array<{ gain: number; pending: number }> = [];
        mockSource.disconnect.mockImplementation(() =>
          atCleanup.push({ gain: param.value, pending: pending() }),
        );
        const pass = (ms: number) => {
          for (let step = 0; step < ms; step += 5) {
            now += 0.005;
            vi.advanceTimersByTime(5);
          }
        };
        pass(seconds * 1000);
        const released = param.value;
        expect(released).toBeGreaterThan(0.2);
        expect(pending()).toBeGreaterThan(0);
        act(() => result.current.releaseNote('pad'));
        expect(param.value).toBeCloseTo(released, 6);
        const heard = [param.value];
        for (let step = 0; step < 240; step += 1) {
          pass(5);
          heard.push(param.value);
        }
        expect(heard.every((gain, i) => i === 0 || gain <= heard[i - 1])).toBe(true);
        expect(atCleanup).toEqual([{ gain: 0, pending: 0 }]);
      });
    });
  });
});
