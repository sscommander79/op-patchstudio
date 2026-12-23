import { describe, expect, it } from 'vitest';
import {
  describeFeedback,
  emptyQueue,
  quotedTarget,
  transition,
  type Identity,
  type QueueEvent,
  type QueueState,
  type Target,
} from '../../components/library/exportQueue';

const identity = (id: string, name = id.toUpperCase()): Identity => ({
  id,
  name,
  type: 'drum',
  createdAt: 1,
});
const preset = (id: string): Target => ({ kind: 'preset', preset: identity(id) });
const batch: Target = { kind: 'selected', presetIds: ['a', 'b'] };

const request = (id: string): QueueEvent => ({ type: 'request', target: preset(id) });
const done = (attempt: number): QueueEvent => ({
  type: 'settle',
  attempt,
  result: { outcome: 'done', line: `line ${attempt}` },
});
const failed = (attempt: number): QueueEvent => ({
  type: 'settle',
  attempt,
  result: { outcome: 'failed', error: `error ${attempt}` },
});
const canceled = (attempt: number): QueueEvent => ({
  type: 'settle',
  attempt,
  result: { outcome: 'canceled', line: `canceled ${attempt}` },
});

const presetIds = (state: QueueState) =>
  state.waiting.map((item) => (item.target.kind === 'preset' ? item.target.preset.id : ''));
const shown = (state: QueueState) =>
  describeFeedback(state, (target) => quotedTarget(target, []))?.message ?? '';

/** What must hold after any event, whatever came before it. */
function invariants(state: QueueState) {
  const attempts = [...(state.active ? [state.active] : []), ...state.waiting].map((a) => a.id);
  expect(new Set(attempts).size, 'attempt ids are unique').toBe(attempts.length);
  expect(new Set(presetIds(state)).size, 'a preset waits once').toBe(state.waiting.length);
  if (!state.active) expect(state.waiting, 'nothing waits on an idle page').toEqual([]);
  if (state.active && !state.active.cancelling && state.active.target.kind === 'preset')
    expect(presetIds(state)).not.toContain(state.active.target.preset.id);
  if (state.active)
    expect(state.reports.map((report) => report.attempt)).toContain(state.active.id);

  const message = shown(state);
  const names = state.waiting.map((item) => quotedTarget(item.target, []));
  const activeName = state.active ? quotedTarget(state.active.target, []) : '';
  const promised = /^([^.]+) (?:will download|is already waiting)/.exec(message)?.[1];
  if (promised) expect(names, 'only a waiting export is promised').toContain(promised);
  const running = /^(.+) is already being prepared/.exec(message)?.[1];
  if (running) {
    expect(running).toBe(activeName);
    expect(state.active?.cancelling, 'a canceled export is not promised').toBe(false);
  }
  const starting = /Starting the waiting download of (.+)\.$/.exec(message)?.[1];
  if (starting) expect(starting).toBe(activeName);
}

function run(events: QueueEvent[]) {
  const states: QueueState[] = [];
  let state = emptyQueue;
  for (const event of events) {
    state = transition(state, event);
    invariants(state);
    states.push(state);
  }
  return { state, states, messages: states.map(shown) };
}

describe('library export queue', () => {
  it('starts when idle and queues while running, with feedback for each request', () => {
    const { state, messages } = run([request('a'), request('b'), request('c')]);
    expect(state.active?.target).toEqual(preset('a'));
    expect(presetIds(state)).toEqual(['b', 'c']);
    expect(messages).toEqual([
      '',
      '“B” will download when the current export finishes.',
      '“C” will download after the downloads ahead of it.',
    ]);
  });

  it('adds no attempt for a repeated request, and numbers each repeat for announcing', () => {
    const { state, states, messages } = run([
      request('a'),
      request('a'),
      request('b'),
      request('b'),
      request('b'),
    ]);
    expect(presetIds(state)).toEqual(['b']);
    expect(messages[1]).toBe('“A” is already being prepared. It will download once.');
    expect(messages[4]).toBe('“B” is already waiting to download.');
    expect(states[4].feedback!.sequence).toBeGreaterThan(states[3].feedback!.sequence);
  });

  it('ignores a batch request while an export runs', () => {
    const before = run([request('a')]).state;
    expect(transition(before, { type: 'request', target: batch })).toBe(before);
  });

  it('removes a canceled waiting attempt and says so', () => {
    const { state, messages } = run([request('a'), request('b'), { type: 'cancel', attempt: 2 }]);
    expect(state.waiting).toEqual([]);
    expect(messages[2]).toBe('Canceled the waiting download of “B”.');
  });

  it('keeps ownership of a canceled export until it settles, and drops its promise at once', () => {
    const { state, messages } = run([request('a'), request('a'), { type: 'cancel', attempt: 1 }]);
    expect(state.active).toMatchObject({ id: 1, cancelling: true });
    expect(messages[2]).toBe('Canceling “A”.');
    expect(transition(state, { type: 'cancel', attempt: 1 })).toBe(state);
    expect(transition(state, { type: 'progress', attempt: 1, progress: 'late' })).toBe(state);
    expect(transition(state, { type: 'warn', attempt: 1, warnings: ['late'] })).toBe(state);
  });

  it('gives a request made while canceling one fresh attempt', () => {
    const { state, messages } = run([
      request('a'),
      request('b'),
      { type: 'cancel', attempt: 1 },
      request('a'),
      request('a'),
      canceled(1),
    ]);
    expect(messages[3]).toBe('“A” will download after the downloads ahead of it.');
    expect(state.active?.target).toEqual(preset('b'));
    expect(presetIds(state)).toEqual(['a']);
    expect(messages[5]).toBe('A: canceled. Starting the waiting download of “B”.');
  });

  it('settles and starts the next in one step, keeping every outcome', () => {
    const { state, messages } = run([request('a'), request('b'), request('c'), done(1), failed(2)]);
    expect(messages[3]).toBe('A: download requested. Starting the waiting download of “B”.');
    expect(messages[4]).toBe('Starting the waiting download of “C”.');
    expect(state.reports).toMatchObject([
      { attempt: 1, line: 'line 1' },
      { attempt: 2, error: 'error 2' },
      { attempt: 3 },
    ]);
  });

  it('settles each attempt once', () => {
    const state = run([request('a'), request('b'), done(1)]).state;
    expect(transition(state, done(1))).toBe(state);
  });

  it('withdraws promises when idle and clears reports only for the next request', () => {
    const idle = run([request('a'), request('a'), failed(1)]);
    expect(idle.state.active).toBeNull();
    expect(idle.state.feedback).toBeNull();
    expect(idle.state.reports).toHaveLength(1);
    const next = transition(idle.state, request('b'));
    expect(next.reports).toEqual([{ attempt: 2, warnings: [] }]);
  });

  it.each(['gone', 'present'] as const)(
    'removes waiting attempts for deleted presets and names them (%s)',
    (type) => {
      const event: QueueEvent =
        type === 'gone'
          ? { type: 'gone', presetIds: ['b', 'd', 'a'] }
          : { type: 'present', presets: [identity('c')] };
      const { state, messages } = run([
        request('a'),
        request('b'),
        request('c'),
        request('d'),
        event,
      ]);
      expect(state.active?.target).toEqual(preset('a'));
      expect(presetIds(state)).toEqual(['c']);
      expect(messages[4]).toBe('“B”, “D” are no longer in the library and will not be downloaded.');
    },
  );

  it('changes nothing when no waiting preset is gone', () => {
    const state = run([request('a'), request('b')]).state;
    expect(transition(state, { type: 'gone', presetIds: ['z'] })).toBe(state);
  });

  it('uses the fetched identity for later wording', () => {
    const { state } = run([
      request('a'),
      {
        type: 'resolve',
        attempt: 1,
        target: { kind: 'preset', preset: identity('a', 'Renamed') },
      },
      request('a'),
    ]);
    expect(shown(state)).toBe('“Renamed” is already being prepared. It will download once.');
  });

  it('takes refreshed names for waiting and unread exports, keeping order and attempts', () => {
    const before = run([request('a'), request('b'), request('c')]).state;
    const fresh = [identity('a', 'A2'), identity('b', 'B2'), identity('c')];
    const after = transition(before, { type: 'present', presets: fresh });
    expect(after.waiting.map((item) => item.id)).toEqual([2, 3]);
    expect(after.waiting.map((item) => quotedTarget(item.target, []))).toEqual(['“B2”', '“C”']);
    expect(quotedTarget(after.active!.target, [])).toBe('“A2”');
    expect(after.feedback).toEqual(before.feedback);
    expect(transition(after, { type: 'present', presets: fresh })).toBe(after);
  });

  it('renames one preset without treating the others as gone', () => {
    const before = run([request('a'), request('b'), request('c')]).state;
    const after = transition(before, { type: 'renamed', preset: identity('b', 'B2') });
    expect(after.waiting.map((item) => quotedTarget(item.target, []))).toEqual(['“B2”', '“C”']);
    expect(after.feedback).toEqual(before.feedback);
    expect(transition(after, { type: 'renamed', preset: identity('b', 'B2') })).toBe(after);
  });

  it('keeps the name actually read for the running export', () => {
    const read = run([
      request('a'),
      { type: 'resolve', attempt: 1, target: { kind: 'preset', preset: identity('a', 'Read') } },
    ]).state;
    expect(transition(read, { type: 'present', presets: [identity('a', 'Later')] })).toBe(read);
  });

  it('expires only the message it was set for', () => {
    const state = run([request('a'), request('b'), { type: 'cancel', attempt: 2 }]).state;
    const sequence = state.feedback!.sequence;
    expect(transition(state, { type: 'expire', sequence: sequence - 1 })).toBe(state);
    expect(transition(state, { type: 'expire', sequence }).feedback).toBeNull();
  });

  it('names one speaker for each change', () => {
    const { states } = run([
      request('a'),
      request('b'),
      { type: 'progress', attempt: 1, progress: 'one of two' },
      { type: 'cancel', attempt: 1 },
      canceled(1),
      done(2),
    ]);
    expect(states.map((state) => state.speaking)).toEqual([
      'status',
      'feedback',
      'status',
      'feedback',
      'feedback',
      'status',
    ]);
  });

  it('forgets everything on leaving and ignores what arrives later', () => {
    const { state } = run([request('a'), request('b'), { type: 'leave' }, done(1)]);
    expect(state).toMatchObject({ active: null, waiting: [], reports: [], feedback: null });
  });
});
