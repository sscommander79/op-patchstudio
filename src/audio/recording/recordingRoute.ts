/**
 * Where the sound comes from and where the notes go to: what the user wants, and what of it is
 * connected. A wish stays until the user has another one, so a device that is unplugged is used
 * again as soon as it is back. The sound and the notes wait for their devices each on their own.
 */
import { isOwnId, type OpenedInput } from './openedInput';

export interface WantedRoute {
  /** The id of an input. Empty for the default input, whichever that is. */
  input: string;
  /** The id of a MIDI output. Empty when none was chosen yet. */
  output: string;
}
interface Connected {
  /** Before the browser was asked, their ids are empty. */
  inputs: readonly OpenedInput[];
  /** Undefined before the browser was asked. */
  outputs: readonly { id: string }[] | undefined;
}
export interface RecordingRoute extends WantedRoute {
  /** `unknown`: the browser does not tell yet which inputs there are. */
  inputState: 'there' | 'unknown' | 'missing';
  outputState: 'there' | 'unknown' | 'missing' | 'none';
  /**
   * Differs whenever something else may be recorded than before. What was checked on another one
   * says nothing. “Default input” can be another device without having another id, so everything
   * that the browser tells of the inputs counts for it.
   */
  identity: string;
}

/** What is recorded with now. An input or output that is missing is left empty. */
export function presentRoute(wanted: WantedRoute, { inputs, outputs }: Connected): RecordingRoute {
  const isThere = !wanted.input || inputs.some(({ deviceId }) => deviceId === wanted.input),
    input = isThere ? wanted.input : '',
    hasOutput = !!wanted.output && !!outputs?.some(({ id }) => id === wanted.output),
    output = hasOutput ? wanted.output : '';
  return {
    input,
    output,
    inputState: isThere ? 'there' : inputs.some(({ deviceId }) => deviceId) ? 'missing' : 'unknown',
    outputState: !wanted.output ? 'none' : hasOutput ? 'there' : outputs ? 'missing' : 'unknown',
    identity: JSON.stringify([
      input,
      output,
      isOwnId(input)
        ? undefined
        : inputs.map(({ deviceId, groupId, label }) => [deviceId, groupId, label]),
    ]),
  };
}
