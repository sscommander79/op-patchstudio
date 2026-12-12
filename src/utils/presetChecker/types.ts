export const MAX_BYTES = 268_435_456;
export const MAX_ENTRIES = 512;
export const CHUNK_BYTES = 65_536;
export interface ByteBudget { bytes: number; signal?: AbortSignal }
export interface Problem { severity: 'error' | 'warning'; code: string; path?: string; message: string }
export class CheckerError extends Error {
  readonly code: string;
  constructor(code: string, message: string) { super(message); this.code = code; }
}
export interface CheckerEntry {
  name: string;
  directory: boolean;
  rawName: Uint8Array;
  external: number;
  host: number;
  flags: number;
  method: number;
  declaredSize: number;
  chunks: (budget: ByteBudget) => AsyncGenerator<Uint8Array>;
}
