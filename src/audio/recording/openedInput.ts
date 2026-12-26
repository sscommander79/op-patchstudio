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
/** Whether the id is that of one device, and not of whichever the browser takes. */
export const isOwnId = (id: string | undefined) => id !== undefined && !STAND_INS.includes(id);
const wordsOf = (text: string) =>
  text
    .normalize('NFKC')
    .toLowerCase()
    .split(/[^\p{L}\p{M}\p{N}]+/u)
    .filter(Boolean)
    .join(' ');

/** What Chrome puts behind a name: the numbers of a USB device, or how it is connected. */
const ENDING =
  /\(\s*(?:[\da-f]{4}\s*:\s*[\da-f]{4}|built-in|usb|bluetooth(?:\s+le)?|virtual|aggregate|airplay|hdmi|displayport|firewire|thunderbolt|pci|avb)\s*\)\s*$/i;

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
type Name = ReturnType<typeof nameOf>;

/** `part` when one name says all that the other does and more, as “Yeti” and “Yeti Nano” do. */
function compareNames(one: Name, other: Name): Answer | 'part' {
  const holds = (long: string, short: string) => ` ${long} `.includes(` ${short} `);
  // The word alone is no name.
  if (!one || !other || one.name === other.word || other.name === one.word) return 'unknown';
  if (one.name === other.name)
    return one.ending === other.ending || !one.ending || !other.ending ? 'same' : 'part';
  return holds(one.name, other.name) || holds(other.name, one.name) ? 'part' : 'other';
}
const compareIds = (a: string | undefined, b: string | undefined): Answer =>
  !isOwnId(a) || !isOwnId(b) ? 'unknown' : a === b ? 'same' : 'other';

/**
 * What is compared. The name is read once, with the id that came with its label: with another id
 * the word before the name would no longer be told from it.
 */
interface KnownInput {
  deviceId?: string;
  groupId?: string;
  name?: Name;
}

/**
 * Only what is clear counts, because a mistake here ends a run in which all is well. An equal id
 * decides, and so does quite another name. A group alone may only be written in another way.
 */
function isOther(a: KnownInput, b: KnownInput) {
  const id = compareIds(a.deviceId, b.deviceId),
    group = compareIds(a.groupId, b.groupId);
  if (id === 'same') return false;
  switch (compareNames(a.name, b.name)) {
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
  let known: KnownInput = {};
  return (opened: OpenedInput = {}): boolean => {
    if (isBound) return true;
    const { deviceId, groupId } = opened,
      input: KnownInput = { deviceId, groupId, name: nameOf(opened) };
    if (isOther(known, input)) return false;
    known = {
      deviceId: isOwnId(known.deviceId) ? known.deviceId : input.deviceId || known.deviceId,
      groupId: known.groupId || input.groupId,
      name: known.name ?? input.name,
    };
    return true;
  };
}
