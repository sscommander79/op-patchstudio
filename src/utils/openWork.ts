/** The recorder or another window that holds work, when one is open. Nothing may take it away. */
export const openWork = () =>
  document.querySelector<HTMLElement>('[data-recording-modal="true"], [data-workspace-modal]');
