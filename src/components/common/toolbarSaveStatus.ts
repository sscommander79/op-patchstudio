const compactLabels: Record<string, string> = {
  'Checking saved work…': 'Checking…',
  'Saving…': 'Saving…',
  'Saved in this browser': 'Saved',
  'Save failed · Retry': 'Save failed',
  'Unsaved changes': 'Unsaved',
  'Ready to edit': 'Ready',
};

export function getCompactSaveStatus(fullStatus: string): string {
  return compactLabels[fullStatus] ?? fullStatus;
}
