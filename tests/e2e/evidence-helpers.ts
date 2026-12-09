import { mkdir } from 'node:fs/promises';
import path from 'node:path';

/** Create portable evidence paths, including when the environment variable is empty. */
export async function evidenceFile(collection: string, relative: string) {
  const file = path.resolve(
    process.env.OPSTUDIO_EVIDENCE_DIR || 'test-results/evidence',
    collection,
    relative,
  );
  await mkdir(path.dirname(file), { recursive: true });
  return file;
}
