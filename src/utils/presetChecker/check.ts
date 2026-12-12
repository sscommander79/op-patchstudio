import type { Problem } from './types';
export interface CheckResult { problems: Problem[]; bytesRead: number; entries: number }
export interface CheckOptions { signal?: AbortSignal; onProgress?: (path: string, bytes: number) => void }
export async function checkZip(_file: Blob, _options: CheckOptions = {}): Promise<CheckResult> { return { problems: [], bytesRead: 0, entries: 0 }; }
export async function checkFolder(_files: readonly File[], _options: CheckOptions = {}): Promise<CheckResult> { return { problems: [], bytesRead: 0, entries: 0 }; }
