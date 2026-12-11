export type SaveStatusLabel =
  | 'Checking saved work…'
  | 'Saving…'
  | 'Saved in this browser'
  | 'Save failed · Retry'
  | 'Unsaved changes'
  | 'Ready to edit';

const compactLabels: Record<SaveStatusLabel, string> = {
  'Checking saved work…': 'Checking…',
  'Saving…': 'Saving…',
  'Saved in this browser': 'Saved',
  'Save failed · Retry': 'Save failed',
  'Unsaved changes': 'Unsaved',
  'Ready to edit': 'Ready',
};

export function getCompactSaveStatus(fullStatus: SaveStatusLabel): string {
  // Preserve a safe runtime fallback for untyped callers without prototype lookup.
  return Object.hasOwn(compactLabels, fullStatus) ? compactLabels[fullStatus] : fullStatus;
}
