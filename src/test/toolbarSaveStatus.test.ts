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
  ])('renders %s as %s without dropping unfamiliar status information', (full, short) => {
    expect(getCompactSaveStatus(full)).toBe(short);
  });
});
