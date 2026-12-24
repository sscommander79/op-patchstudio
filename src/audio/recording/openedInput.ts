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

/** What Chrome puts behind a name: the numbers of a USB device, or how it is connected. */
const ENDING =
  /\((?:[\da-f]{4}:[\da-f]{4}|built-in|usb|bluetooth(?: le)?|virtual|aggregate|airplay|hdmi|displayport|firewire|thunderbolt|pci|avb)\)\s*$/i;

/** A label without what is only presentation. `word` is the one for “default” before the name. */
function nameOf({ deviceId, label = '' }: OpenedInput) {
  const dash = label.indexOf(' - '),
    isStandIn = deviceId === 'default' || deviceId === 'communications',
    first = dash > 0 ? wordsOf(label.slice(0, dash)) : '',
    word = isStandIn || first === 'default' ? first : '',
    text = word ? label.slice(dash) : label,
    ending = wordsOf(ENDING.exec(text)?.[0] ?? ''),
    name = wordsOf(text.replace(ENDING, ''));
  return name && name !== 'default' ? { name, ending, word } : undefined;
}
/** `part` when one name says all that the other does and more, as “Yeti” and “Yeti Nano” do. */
function compareNames(a: OpenedInput, b: OpenedInput): Answer | 'part' {
  const one = nameOf(a),
    other = nameOf(b),
    holds = (long: string, short: string) => ` ${long} `.includes(` ${short} `);
  // The word alone is no name.
  if (!one || !other || one.name === other.word || other.name === one.word) return 'unknown';
  if (one.name === other.name)
    return one.ending === other.ending || !one.ending || !other.ending ? 'same' : 'part';
  return holds(one.name, other.name) || holds(other.name, one.name) ? 'part' : 'other';
}
const compareIds = (a: string | undefined, b: string | undefined): Answer =>
  !isOwnId(a) || !isOwnId(b) ? 'unknown' : a === b ? 'same' : 'other';

/**
 * Only what is clear counts, because a mistake here ends a run in which all is well. An equal id
 * decides, and so does quite another name. A group alone may only be written in another way.
 */
function isOther(a: OpenedInput, b: OpenedInput) {
  const id = compareIds(a.deviceId, b.deviceId),
    group = compareIds(a.groupId, b.groupId);
  if (id === 'same') return false;
  switch (compareNames(a, b)) {
    case 'other':
      return true;
    case 'part':
      return id === 'other' || group === 'other';
    case 'same':
      return id === 'other' && group === 'other';
    case 'unknown':
      return id === 'other' && group !== 'same';
  }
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
      label: nameOf(known) ? known.label : input.label || known.label,
    };
    return true;
  };
}
