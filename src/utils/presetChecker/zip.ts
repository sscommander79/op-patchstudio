import type { ByteBudget, CheckerEntry } from './types';
export async function readZip(_blob: Blob): Promise<CheckerEntry[]> { return []; }
export async function* entryChunks(_blob: Blob, _offset: number, _length: number, _method: number, _budget: ByteBudget): AsyncGenerator<Uint8Array> {
  yield new Uint8Array();
}
