import { describe, expect, it } from 'vitest';
import { getCompactSaveStatus } from '../components/common/toolbarSaveStatus';

describe('compact toolbar save labels', () => {
  it.each([
    ['Checking saved work…', 'Checking…'],
    ['Saving…', 'Saving…'],
    ['Saved in this browser', 'Saved'],
    ['Save failed · Retry', 'Save failed'],
    ['Unsaved changes', 'Unsaved'],
    ['Ready to edit', 'Ready'],
    ['A future status', 'A future status'],
  ] as const)('renders %s as %s without dropping unfamiliar status information', (full, short) => {
    if (full === 'A future status') {
      // @ts-expect-error Future labels require a union/mapping update in production.
      expect(getCompactSaveStatus(full)).toBe(short);
    } else {
      expect(getCompactSaveStatus(full)).toBe(short);
    }
  });
  it('does not resolve prototype keys as short labels', () => {
    // @ts-expect-error Prototype keys are outside the save-status label union.
    expect(getCompactSaveStatus('toString')).toBe('toString');
  });
});
