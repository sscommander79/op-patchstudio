/**
 * What a run of several sounds says in place of `AutoSampler` and the recorder. Their words are for
 * takes that stay in review: finished takes are kept, a note can be recorded again, the input can be
 * enabled again. In a run a sound is saved as a whole or not at all, and nobody can do any of that.
 *
 * So these tell what happened and what to look at. What was saved is told by `sounds`.
 */
import type { AutoSampleFailure, TakeDiagnostic, TakeDiagnosticKind } from './autoSampler';
import { CAPTURE_ENDED } from './captureSession';

const BEFORE_THE_REST = 'before you record the remaining sounds';

export const OUTPUT_GONE = `The selected MIDI output disconnected. Reconnect it ${BEFORE_THE_REST}.`;
export const INPUT_CLOSED = `The audio input could not be opened. Check the permission for it and the selected device ${BEFORE_THE_REST}.`;

export const ANOTHER_INPUT = `The browser took another audio input than at the start, so nothing more was played. Reconnect the input or choose the one you want ${BEFORE_THE_REST}.`;

const RECORDER: Record<keyof typeof CAPTURE_ENDED, string> = {
  processor: `The recorder stopped working. Check the audio input ${BEFORE_THE_REST}.`,
  disconnected: `The selected input disconnected. Reconnect it ${BEFORE_THE_REST}.`,
  interrupted: `Audio capture was interrupted. Check the audio input ${BEFORE_THE_REST}.`,
  notOpened: `The audio input did not open within 20 seconds. Reconnect it or choose another input, and close other audio apps, ${BEFORE_THE_REST}.`,
  full: `There is no more room for recordings. Remove what was recorded ${BEFORE_THE_REST}.`,
  fullForMore: `There is no more room for recordings. Remove what was recorded ${BEFORE_THE_REST}.`,
};
/** The recorder adds to some of them where it happened, and that stays. */
export const recorderText = (message: string) =>
  (Object.keys(RECORDER) as Array<keyof typeof RECORDER>).reduce(
    (text, reason) => text.replace(CAPTURE_ENDED[reason], RECORDER[reason]),
    message,
  );

export const closingText = (reason: string) =>
  `The audio input could not be closed. Check it ${BEFORE_THE_REST}. (${reason})`;
export const sendText = (reason: string) =>
  `The MIDI output could not send a message. Check it ${BEFORE_THE_REST}. (${reason})`;
export const stuckNoteText = (note: number, reason: string) =>
  `MIDI note ${note} could not be released, so it may still be sounding. Stop it on the instrument. (${reason})`;

/** Nothing for what is right in a run as well. */
const NOTES: Record<TakeDiagnosticKind, string | undefined> = {
  silent: undefined,
  clipped: undefined,
  'previous-sound': undefined,
  // It is saved already, so there is no more keeping it.
  'input-paused':
    'The audio input paused for a moment during this note and then caught up. Listen for a gap in the sound.',
  'tail-cut': undefined,
};
export const noteText = ({ kind, message }: TakeDiagnostic) => NOTES[kind] ?? message;

const kHz = (rate: number) => `${Number((rate / 1000).toFixed(1))} kHz`;

/** What the run saw itself while `AutoSampler` played a range. */
export interface RangeFacts {
  name: string;
  /** What the recorder reported, in the words of the run. */
  recorder?: string;
  /** Why the output did not take a message. */
  output?: string;
  /** The rates of the inputs that were opened, in their order. */
  rates: readonly number[];
}
export function rangeFailureText(
  { code, note, message }: AutoSampleFailure,
  { name, recorder, output, rates }: RangeFacts,
): string {
  switch (code) {
    case 'capacity':
      return `There is no more room to record “${name}” to its end. Remove what was recorded ${BEFORE_THE_REST}.`;
    case 'input': {
      if (recorder !== undefined) return recorder;
      const [first] = rates,
        last = rates.at(-1);
      return first !== undefined && last !== undefined && first !== last
        ? `The audio input changed from ${kHz(first)} to ${kHz(last)} while “${name}” was recorded, and one sound cannot have both. Choose one rate for the input ${BEFORE_THE_REST}.`
        : INPUT_CLOSED;
    }
    case 'readiness':
      return `The recorder was not ready for MIDI note ${note} in time, so the note was not played. Check the audio input, and close other demanding apps, ${BEFORE_THE_REST}.`;
    case 'midi-output':
      return output === undefined ? OUTPUT_GONE : sendText(output);
    case 'incomplete':
    case 'silent':
      return `MIDI note ${note} was not recorded completely. The audio input may have paused. Check it, and close other demanding apps, ${BEFORE_THE_REST}.`;
    case 'capture':
    case 'busy':
      return recorder ?? message;
  }
}
