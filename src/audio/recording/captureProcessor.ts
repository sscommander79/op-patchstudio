import { LISTENING, type FadeRequest, type QuietRequest } from './listening';
import { CaptureCore, type CaptureOptions, type CaptureProcessResult } from './captureCore';

declare const AudioWorkletProcessor: { new (options?: unknown): { port: MessagePort } };
declare const currentFrame: number;
declare const sampleRate: number;
declare function registerProcessor(name: string, ctor: unknown): void;

type ProcessorConfig = Omit<CaptureOptions, 'sampleRate' | 'channels'> & { channels?: number };

type CaptureCommand =
  | {
      type:
        | 'arm'
        | 'start'
        | 'stop'
        | 'close'
        | 'ack-take'
        | 'ack-meter'
        | 'mark-note'
        | 'mark-release';
    }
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
  /** The clock comparison: see `clockGap`. */
  private leastBehind = Infinity;
  private greatestGap = 0;
  private lastBehind = -Infinity;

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
          this.noticePause();
          this.core?.startManual();
        } else if (event.data.type === 'await-quiet') {
          // The core exists only once audio has arrived.
          if (this.core) this.core.awaitQuiet(event.data.request);
          else this.quietRequest = event.data.request;
        } else if (event.data.type === 'mark-note') {
          this.core?.markNote();
          // A pause that was made up for before the note cost the note nothing.
          this.greatestGap = 0;
          this.port.postMessage({ type: 'note-marked' });
        } else if (event.data.type === 'mark-release') {
          this.core?.markRelease();
        } else if (event.data.type === 'finish-when-faded') {
          this.core?.finishWhenFaded(event.data.request);
        } else if (event.data.type === 'ack-take') this.core?.acknowledgeTake();
        else if (event.data.type === 'ack-meter') this.core?.acknowledgeMeter();
        else if (event.data.type === 'stop') {
          const result = this.core?.stop();
          if (result) this.publish(result);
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
      const missing = outputs[0]?.[0]?.length ?? 128;
      this.missingFrames += missing;
      const active =
        this.requested !== 'monitoring' ||
        (!!this.core && this.core.state !== 'monitoring' && this.core.state !== 'stopped');
      if (!active && this.core?.state === 'monitoring')
        this.core.invalidateMonitoringTimeline(missing / sampleRate);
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
      this.noticePause();
      const result = this.core.process(input, currentFrame);
      if (result.recordingFrames)
        this.port.postMessage({ type: 'recording', recordedFrames: result.recordingFrames });
      if (result.quiet || result.restarted) this.restartClockGap();
      if (result.meter)
        this.port.postMessage({ type: 'meter', ...result.meter, state: result.state });
      if (result.quiet) this.port.postMessage({ type: 'quiet', quiet: result.quiet });
      this.publish(result);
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

  /** While idle: an input that stood still is not trusted at first, as if it was just opened. */
  private noticePause() {
    if (this.core?.state !== 'monitoring' || this.clockGap() <= LISTENING.clockGapSeconds) return;
    this.core.invalidateMonitoringTimeline();
    this.restartClockGap();
  }

  /**
   * Seconds that the audio clock lost against the wall clock, since quiet once that was heard.
   * Only this thread can tell: the page also gets its messages late when nothing is wrong.
   * Infinite once the wall clock was set back, because then the loss cannot be known.
   */
  private clockGap() {
    const behind = Date.now() / 1000 - currentFrame / sampleRate;
    // Audio that catches up wins back one block at a time, which is 16 ms at most. Only a wall
    // clock that was set back wins more at once. Not seen: a step back of about the limit when
    // blocks come unevenly, and one that a pause between the same two blocks makes up for.
    if (this.lastBehind - behind > LISTENING.clockGapSeconds) this.leastBehind = -Infinity;
    this.lastBehind = behind;
    this.leastBehind = Math.min(this.leastBehind, behind);
    const gap = behind - this.leastBehind;
    this.greatestGap = Math.max(this.greatestGap, gap);
    return gap;
  }
  private restartClockGap() {
    this.leastBehind = Infinity;
    this.greatestGap = 0;
  }

  private publish({ takes, silence }: CaptureProcessResult) {
    const clock = {
      clockGapSeconds: this.clockGap(),
      greatestClockGapSeconds: this.greatestGap,
    };
    if (silence)
      this.port.postMessage({ type: 'silence', silence: { ...silence, sampleRate, ...clock } });
    for (const take of takes) {
      const transfer = take.channels.map((channel) => channel.buffer);
      this.port.postMessage(
        {
          type: 'take',
          take: { ...take, sampleRate, channelCount: take.channels.length, ...clock },
        },
        transfer,
      );
    }
  }
}

registerProcessor('op-patchstudio-capture', OpPatchCaptureProcessor);
