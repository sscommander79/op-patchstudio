import { describe, expect, it } from 'vitest';
import { inputWatch, type OpenedInput } from '../../../audio/recording/openedInput';

/** Whether a run goes on after the openings before the last one, and with the last one. */
const goesOn = (asked: string, ...inputs: Array<OpenedInput | undefined>) => {
  const isSame = inputWatch(asked),
    answers = inputs.map(isSame);
  expect(answers.slice(0, -1)).not.toContain(false);
  return answers.at(-1);
};
const chrome: OpenedInput = {
    deviceId: 'default',
    groupId: 'group-1',
    label: 'Default - Scarlett 2i2 USB (1235:8210)',
  },
  safari: OpenedInput = { deviceId: 'id-1', groupId: 'group-1', label: 'Scarlett 2i2 USB' };

describe('the input that a run began with', () => {
  it.each<[string, OpenedInput, OpenedInput]>([
    [
      'the default of Chrome is another one',
      chrome,
      { deviceId: 'default', groupId: 'group-2', label: 'Default - MacBook Pro Microphone' },
    ],
    [
      'another one with an id of its own',
      safari,
      { deviceId: 'id-2', groupId: 'group-2', label: 'MacBook Pro Microphone' },
    ],
    [
      'an id of its own, and nothing else is told',
      { deviceId: 'id-1' },
      { deviceId: 'id-2', groupId: '', label: '' },
    ],
    [
      'one with a longer name of the same make, by its group',
      { deviceId: 'default', groupId: 'group-1', label: 'Default - Yeti' },
      { deviceId: 'default', groupId: 'group-2', label: 'Default - Yeti Nano' },
    ],
    [
      'one with a longer name of the same make, by its id',
      { deviceId: 'id-1', label: 'Yeti (046d:0ab7)' },
      { deviceId: 'id-2', label: 'Yeti Nano (046d:0ab8)' },
    ],
    [
      'one whose name begins with that of the first',
      { groupId: 'group-1', label: 'Yeti' },
      { groupId: 'group-2', label: 'Yeti - Stereo' },
    ],
    [
      'the same name with the numbers of another maker',
      { deviceId: 'default', groupId: 'group-1', label: 'Default - USB Audio (1111:2222)' },
      { deviceId: 'default', groupId: 'group-2', label: 'Default - USB Audio (3333:4444)' },
    ],
    ['only the label is told', { label: 'Scarlett 2i2 USB' }, { label: 'Built-in Microphone' }],
    [
      'two plugs of one computer, which are one group',
      { deviceId: 'default', groupId: 'built-in', label: 'Default - External Microphone' },
      { deviceId: 'default', groupId: 'built-in', label: 'Default - MacBook Pro Microphone' },
    ],
    [
      'Windows, where only the name in brackets tells them apart',
      { deviceId: 'default', label: 'Default - Microphone (Scarlett 2i2)' },
      { deviceId: 'default', label: 'Default - Microphone (Realtek Audio)' },
    ],
    [
      'a second one of the same make',
      safari,
      { deviceId: 'id-2', groupId: 'group-2', label: safari.label },
    ],
  ])('is noticed to have changed: %s', (_, first, later) => {
    expect(goesOn('', first, first, later)).toBe(false);
    expect(goesOn('', later, first)).toBe(false);
  });

  it.each<[string, OpenedInput | undefined, OpenedInput | undefined]>([
    ['nothing is told at all', undefined, {}],
    ['nothing is told later', chrome, {}],
    ['only empty values come later', chrome, { deviceId: '', groupId: '', label: '' }],
    ['nothing was told at first', { deviceId: '', groupId: '', label: '' }, safari],
    ['the group is left out', safari, { deviceId: 'id-1', label: 'Scarlett 2i2 USB' }],
    ['the id is “default” only once', chrome, safari],
    ['the id is left out, the label has the word for it', { ...chrome, deviceId: '' }, safari],
    ['the id has another form', safari, { ...safari, deviceId: 'ID_1' }],
    ['only the label is there with a new id', { ...safari, groupId: '' }, { ...safari, groupId: '', deviceId: 'id-2' }], // prettier-ignore
    ['the group has another form', chrome, { ...chrome, groupId: 'GROUP_1' }],
    ['the group has another form, and nothing else is told', { groupId: 'group-1' }, { deviceId: 'default', groupId: 'GROUP_1', label: '' }], // prettier-ignore
    ['the name is only a part of the other', safari, { groupId: 'group-1', label: 'Scarlett' }],
    ['the name is only a part, and nothing else is told', { label: 'Yeti' }, { label: 'Yeti Nano' }], // prettier-ignore
    ['the group and the ending in brackets have another form', chrome, { ...chrome, groupId: 'GROUP_1', label: 'Scarlett 2i2 usb' }], // prettier-ignore
    ['the group has another form, and only one label says how it is connected', { ...safari, deviceId: '' }, { groupId: 'GROUP_1', label: 'Default - Scarlett 2i2 USB (Built-in)' }], // prettier-ignore
    ['the label is only the word for it, and the group has another form', { ...chrome, label: 'Standard - Scarlett' }, { ...chrome, groupId: 'GROUP_1', label: 'Standard' }], // prettier-ignore
    ['the label is only the word for it', chrome, { ...chrome, label: 'Default' }],
    ['the label is only the word for it in German', { ...chrome, label: 'Standard - Scarlett' }, { ...chrome, label: 'Standard' }], // prettier-ignore
    ['the word for it is in French', { ...chrome, label: 'Par défaut - Scarlett 2i2 USB' }, safari],
    ['the label has other spaces and capitals', safari, { ...safari, deviceId: '', label: ' SCARLETT  2i2-usb ' }], // prettier-ignore
    ['the label is longer', safari, { ...safari, deviceId: '', label: 'Scarlett 2i2 USB (Built-in)' }], // prettier-ignore
    ['the label is something else, but the id is the same', safari, { ...safari, label: 'Line' }],
    ['the label has no letters', { label: '…' }, { label: 'Scarlett' }],
  ])('is not taken for another one when %s', (_, first, later) => {
    expect(goesOn('', first, later, first)).toBe(true);
    expect(goesOn('', later, first, later)).toBe(true);
  });

  it('keeps its name as it was read at first, when a later opening tells its own id', () => {
    const german = { deviceId: 'default', groupId: 'group-1', label: 'Standard - Scarlett' },
      own = { deviceId: 'id-1', groupId: 'group-1', label: 'Scarlett' },
      regrouped = { ...german, groupId: 'GROUP_1' };
    expect(goesOn('', german, own, regrouped)).toBe(true);
    expect(goesOn('', regrouped, own, german)).toBe(true);
    expect(goesOn('', own, german, regrouped)).toBe(true);
    // Another input is still noticed after that.
    const other = { deviceId: 'default', groupId: 'group-2', label: 'Standard - Webcam' };
    expect(goesOn('', german, own, other)).toBe(false);
  });

  it.each([
    ['Yeti (USB)', 'Yeti ( USB )'],
    ['Yeti (046d:0ab7)', 'Yeti ( 046d : 0ab7 )'],
    ['Buds (Bluetooth LE)', 'Buds ( Bluetooth  LE )'],
  ])('is the same with other spaces inside the brackets: %s, %s', (narrow, wide) => {
    const first = { deviceId: 'default', groupId: 'group-1', label: `Default - ${narrow}` },
      later = { deviceId: 'default', groupId: 'GROUP_1', label: `Default - ${wide}` };
    expect(goesOn('', first, later, first)).toBe(true);
    expect(goesOn('', later, first, later)).toBe(true);
  });

  it('is known from the first opening that tells it', () => {
    const other = { deviceId: 'default', groupId: 'group-2', label: 'Default - Webcam' };
    expect(goesOn('', {}, chrome, other)).toBe(false);
    expect(goesOn('', { deviceId: 'default' }, undefined, safari, other)).toBe(false);
  });

  it('is bound by an id that was asked for, but not by one that stands for another', () => {
    const other = { deviceId: 'id-2', groupId: 'group-2', label: 'Webcam' };
    expect(goesOn('id-1', safari, other)).toBe(true);
    for (const asked of ['default', 'communications'])
      expect(goesOn(asked, safari, other)).toBe(false);
  });
});
