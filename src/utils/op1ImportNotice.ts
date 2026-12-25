/** Told once, by whichever notices it first: the tool that is left, or the project. */
export const leftDuringOP1Import = (filename: string) => ({
  type: 'info' as const,
  title: 'OP-1 import stopped',
  message: `You left the drum tool while “${filename}” was being read. Nothing was added.`,
});
