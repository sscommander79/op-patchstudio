export interface AudioContextFactory {
  createContext: (options?: AudioContextOptions) => AudioContext;
  createOfflineContext?: (channels: number, length: number, rate: number) => OfflineAudioContext;
}
const defaultFactory: AudioContextFactory = {
  createContext: (options) => new AudioContext(options),
  createOfflineContext: (channels, length, rate) => new OfflineAudioContext(channels, length, rate),
};

// Singleton AudioContext manager to prevent memory leaks and handle browser limitations
class AudioContextManager {
  private static instance: AudioContextManager;
  private audioContext: AudioContext | null = null;
  private isInitialized = false;
  private factory = defaultFactory;

  private constructor() {}

  public static getInstance(): AudioContextManager {
    if (!AudioContextManager.instance) {
      AudioContextManager.instance = new AudioContextManager();
    }
    return AudioContextManager.instance;
  }

  /** Close the managed context before replacing the factory; no live context is abandoned. */
  public setFactory(factory: AudioContextFactory = defaultFactory): void {
    if (this.audioContext) throw new Error('Close the AudioContext before changing its factory');
    this.factory = factory;
  }

  /** Owned contexts (capture/preview) use the same injectable creation boundary. */
  public createContext(options?: AudioContextOptions): AudioContext {
    return this.factory.createContext(options);
  }

  public async getAudioContext(): Promise<AudioContext> {
    if (!this.audioContext || this.audioContext.state === 'closed') {
      this.audioContext = this.createContext();
      this.isInitialized = true;
    }

    // Handle suspended state (common in browsers due to autoplay policies)
    if (this.audioContext.state === 'suspended') {
      await this.audioContext.resume();
    }

    return this.audioContext;
  }

  public async closeAudioContext(): Promise<void> {
    const context = this.audioContext;
    this.audioContext = null;
    this.isInitialized = false;
    if (context && context.state !== 'closed') await context.close();
  }

  public getState(): AudioContextState | null {
    return this.audioContext?.state || null;
  }

  public getSampleRate(): number {
    return this.audioContext?.sampleRate || 44100;
  }

  public getCurrentTime(): number | null {
    return this.audioContext?.currentTime ?? null;
  }

  public isReady(): boolean {
    return this.isInitialized && this.audioContext?.state === 'running';
  }

  // Create offline context for rendering
  public createOfflineContext(
    numberOfChannels: number,
    length: number,
    sampleRate: number,
  ): OfflineAudioContext {
    return (this.factory.createOfflineContext ?? defaultFactory.createOfflineContext!)(
      numberOfChannels,
      length,
      sampleRate,
    );
  }

  // Cleanup method for app shutdown
  public cleanup(): Promise<void> {
    return this.closeAudioContext();
  }
}

// Export singleton instance
export const audioContextManager = AudioContextManager.getInstance();

// Cleanup on page unload
if (typeof window !== 'undefined') {
  window.addEventListener('beforeunload', () => {
    audioContextManager.cleanup();
  });
}
