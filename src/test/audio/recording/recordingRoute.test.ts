import { describe, expect, it } from 'vitest';
import { presentRoute } from '../../../audio/recording/recordingRoute';

const line = { deviceId: 'line', groupId: 'interface', label: 'Line in' },
  mic = { deviceId: 'mic', groupId: 'computer', label: 'Microphone' },
  synth = { id: 'synth' };
const identity = (input: string, inputs: Parameters<typeof presentRoute>[1]['inputs']) =>
  presentRoute({ input, output: 'synth' }, { inputs, outputs: [synth] }).identity;

describe('what is recorded with now', () => {
  it('is what is wanted, as far as it is connected', () => {
    const wanted = { input: 'line', output: 'synth' };
    expect(presentRoute(wanted, { inputs: [mic, line], outputs: [synth] })).toMatchObject({
      input: 'line',
      output: 'synth',
      inputState: 'there',
      outputState: 'there',
    });
    expect(presentRoute(wanted, { inputs: [mic], outputs: [synth] })).toMatchObject({
      input: '',
      output: 'synth',
      inputState: 'missing',
    });
    expect(presentRoute(wanted, { inputs: [line], outputs: [] })).toMatchObject({
      input: 'line',
      output: '',
      outputState: 'missing',
    });
  });

  it('is not known before the browser was asked', () => {
    const untold = { inputs: [{ deviceId: '', label: 'Input 1' }], outputs: undefined };
    expect(presentRoute({ input: 'line', output: 'synth' }, untold)).toMatchObject({
      inputState: 'unknown',
      outputState: 'unknown',
    });
    expect(presentRoute({ input: '', output: '' }, untold)).toMatchObject({
      inputState: 'there',
      outputState: 'none',
    });
  });

  it('is the same device for a chosen input, whatever else is connected', () => {
    expect(identity('line', [line])).toBe(identity('line', [mic, line]));
    expect(identity('line', [mic, line])).not.toBe(identity('mic', [mic, line]));
    expect(identity('line', [line])).not.toBe(identity('line', [mic]));
  });

  it.each(['', 'default', 'communications'])('can be another device behind “%s”', (alias) => {
    const behind = (label: string, groupId: string) => [{ deviceId: alias, label, groupId }, mic];
    expect(identity(alias, behind('Line in', 'a'))).toBe(identity(alias, behind('Line in', 'a')));
    expect(identity(alias, behind('Line in', 'a'))).not.toBe(
      identity(alias, behind('Line in', 'b')),
    );
    expect(identity(alias, behind('Line in', 'a'))).not.toBe(identity(alias, behind('Yeti', 'a')));
  });
});
