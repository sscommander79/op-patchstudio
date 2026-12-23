import { LISTENING, type FadeRequest, type QuietRequest } from './listening';
import { CaptureCore, type CaptureOptions, type CaptureProcessResult } from './captureCore';

declare const AudioWorkletProcessor: { new (options?: unknown): { port: MessagePort } };
declare const currentFrame: number;
declare const sampleRate: number;
declare function registerProcessor(name: string, ctor: unknown): void;

type ProcessorConfig = Omit<CaptureOptions, 'sampleRate' | 'channels'> & { channels?: number };

type CaptureCommand =
  | { type: 'arm' | 'start' | 'stop' | 'close' | 'ack-take' | 'ack-meter' }
  | { type: 'await-quiet'; request: QuietRequest }
  | { type: 'finish-when-faded'; request: FadeRequest };

class OpPatchCaptureProcessor extends AudioWorkletProcessor {
  private core: CaptureCore | null = null;
  private requested: 'monitoring' | 'armed' | 'recording' = 'monitoring';
  private readonly config: ProcessorConfig;
  private missingFrames = 0;
  private failed = false;
  private formatSent = false;
  private quietRequest?: QuietRequest;
  private leastBehind = Infinity;

  constructor(options?: { processorOptions?: ProcessorConfig }) {
    super();
    this.config = options?.processorOptions ?? { mode: 'manual' };
    this.port.onmessage = (event: MessageEvent<CaptureCommand>) => {
      try {
        if (event.data.type === 'arm') {
          this.requested = 'armed';
          this.core?.arm();
        } else if (event.data.type === 'start') {
          this.requested = 'recording';
          this.quietRequest = undefined;
          this.core?.startManual();
        } else if (event.data.type === 'await-quiet') {
          // The core exists only once audio has arrived.
          if (this.core) this.core.awaitQuiet(event.data.request);
          else this.quietRequest = event.data.request;
        } else if (event.data.type === 'finish-when-faded') {
          this.core?.finishWhenFaded(event.data.request);
        } else if (event.data.type === 'ack-take') this.core?.acknowledgeTake();
        else if (event.data.type === 'ack-meter') this.core?.acknowledgeMeter();
        else if (event.data.type === 'stop') {
          const result = this.core?.stop();
          if (result) this.publish(result, this.clockGap());
          this.port.postMessage({ type: 'stopped' });
          this.requested = 'monitoring';
        } else if (event.data.type === 'close') {
          this.core?.close();
          this.port.close();
        }
      } catch (error) {
        this.port.postMessage({
          type: 'error',
          message: error instanceof Error ? error.message : 'Capture processor failed',
        });
      }
    };
  }

  process(inputs: Float32Array[][], outputs: Float32Array[][]) {
    for (const output of outputs) for (const channel of output) channel.fill(0);
    if (this.failed) return true;
    const input = inputs[0];
    if (!input?.length || !input[0]?.length) {
      this.missingFrames += outputs[0]?.[0]?.length ?? 128;
      const active =
        this.requested !== 'monitoring' ||
        (!!this.core && this.core.state !== 'monitoring' && this.core.state !== 'stopped');
      if (!active && this.core?.state === 'monitoring') this.core.invalidateMonitoringTimeline();
      if (!this.failed && (active || this.missingFrames > Math.round(sampleRate * 0.5))) {
        this.failed = true;
        this.core?.close();
        this.port.postMessage({
          type: 'error',
          message: active
            ? 'Audio input was interrupted during capture.'
            : 'The selected input produced no audio frames.',
        });
      }
      return true;
    }
    this.missingFrames = 0;
    try {
      if (!this.core) {
        // Track settings can omit or misreport the delivered channel count.
        // Allocate once from the first input block; per-take completion never allocates.
        this.core = new CaptureCore({ ...this.config, sampleRate, channels: input.length });
        if (this.requested === 'armed') this.core.arm();
        else if (this.requested === 'recording') this.core.startManual();
        else if (this.quietRequest) this.core.awaitQuiet(this.quietRequest);
        this.quietRequest = undefined;
      }
      if (!this.formatSent) {
        this.formatSent = true;
        this.port.postMessage({
          type: 'format',
          sampleRate,
          channels: input.length,
          memoryBytes: this.core.memoryBytes,
        });
      }
      if (this.core.state === 'monitoring' && this.clockGap() > LISTENING.clockGapSeconds) {
        // The input stood still and starts again, so what it delivers first is not trusted again.
        this.core.invalidateMonitoringTimeline();
        this.leastBehind = Infinity;
      }
      const result = this.core.process(input, currentFrame);
      if (result.recordingFrames)
        this.port.postMessage({ type: 'recording', recordedFrames: result.recordingFrames });
      if (result.quiet) this.leastBehind = Infinity;
      const clockGap = this.clockGap();
      if (result.meter)
        this.port.postMessage({ type: 'meter', ...result.meter, state: result.state });
      if (result.quiet) this.port.postMessage({ type: 'quiet', quiet: result.quiet });
      this.publish(result, clockGap);
    } catch (error) {
      this.failed = true;
      this.core?.close();
      this.port.postMessage({
        type: 'error',
        message: error instanceof Error ? error.message : 'Capture processor failed',
      });
    }
    return true;
  }

  /**
   * Seconds that the audio clock lost against the wall clock, since quiet once that was heard.
   * Only this thread can tell: the page also gets its messages late when nothing is wrong.
   */
  private clockGap() {
    const behind = Date.now() / 1000 - currentFrame / sampleRate;
    this.leastBehind = Math.min(this.leastBehind, behind);
    return behind - this.leastBehind;
  }

  private publish({ takes, silence }: CaptureProcessResult, clockGapSeconds: number) {
    if (silence) this.port.postMessage({ type: 'silence', silence: { ...silence, sampleRate } });
    for (const take of takes) {
      const transfer = take.channels.map((channel) => channel.buffer);
      this.port.postMessage(
        {
          type: 'take',
          take: { ...take, sampleRate, channelCount: take.channels.length, clockGapSeconds },
        },
        transfer,
      );
    }
  }
}

registerProcessor('op-patchstudio-capture', OpPatchCaptureProcessor);
