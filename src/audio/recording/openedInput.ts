/**
 * Is it still the same input? An input is opened anew for each note. “Default input” is whatever
 * the browser takes at that moment, so with an interface unplugged between two notes the next one
 * would be recorded with the microphone of the computer.
 *
 * Browsers tell different things about an input, and not all of them each time. A value that is
 * missing says nothing, and neither does one that is only written in another way.
 */

/** What the browser tells of the input that it has opened. */
export interface OpenedInput {
  deviceId?: string;
  groupId?: string;
  label?: string;
}
type Answer = 'same' | 'other' | 'unknown';

/** Ids of Chrome that stand for an input which can change. */
const STAND_INS = ['', 'default', 'communications'];
const isOwnId = (id: string | undefined) => id !== undefined && !STAND_INS.includes(id);
const wordsOf = (text: string) =>
  text
    .normalize('NFKC')
    .toLowerCase()
    .split(/[^\p{L}\p{M}\p{N}]+/u)
    .filter(Boolean)
    .join(' ');

/** The label, and what is left without the word for “default” that Chrome puts before it. */
function namesOf({ deviceId, label = '' }: OpenedInput) {
  const whole = wordsOf(label),
    dash = label.indexOf(' - '),
    hasWord = dash >= 0 && (deviceId === 'default' || deviceId === 'communications');
  if (!whole || whole === 'default') return [];
  const name = hasWord ? wordsOf(label.slice(dash)) : whole.replace(/^default /, '');
  return name ? [whole, name] : [whole];
}
/** Some labels say more than others: a port, a way of connection. One in the other is enough. */
function compareNames(a: OpenedInput, b: OpenedInput): Answer {
  const names = namesOf(a),
    others = namesOf(b),
    holds = (long: string, short: string) => ` ${long} `.includes(` ${short} `);
  if (!names.length || !others.length) return 'unknown';
  return names.some((name) => others.some((other) => holds(name, other) || holds(other, name)))
    ? 'same'
    : 'other';
}
const compareIds = (a: string | undefined, b: string | undefined): Answer =>
  !isOwnId(a) || !isOwnId(b) ? 'unknown' : a === b ? 'same' : 'other';

/**
 * Only what is clear counts, because a mistake here ends a run in which all is well. An equal id
 * decides, and so does another name. A new id or group alone does not when something else is equal.
 */
function isOther(a: OpenedInput, b: OpenedInput) {
  const id = compareIds(a.deviceId, b.deviceId),
    group = compareIds(a.groupId, b.groupId),
    name = compareNames(a, b),
    count = (wanted: Answer) => [id, group, name].filter((answer) => answer === wanted).length;
  if (id === 'same') return false;
  return name === 'other' || count('other') > count('same');
}

/**
 * Watches over one run. The function it gives is asked at each opening, and says whether that is
 * still the input that the run began with. An input that is asked for by its own id is bound by the
 * browser already.
 */
export function inputWatch(askedFor: string) {
  const isBound = isOwnId(askedFor);
  let known: OpenedInput = {};
  return (input: OpenedInput = {}): boolean => {
    if (isBound) return true;
    if (isOther(known, input)) return false;
    known = {
      deviceId: isOwnId(known.deviceId) ? known.deviceId : input.deviceId || known.deviceId,
      groupId: known.groupId || input.groupId,
      label: namesOf(known).length ? known.label : input.label || known.label,
    };
    return true;
  };
}
