import { setFlagsFromString } from 'node:v8';
import { runInNewContext } from 'node:vm';

let collect: (() => void) | undefined;
/**
 * Really collects garbage, so that a `WeakRef` tells whether anything still holds its target. A
 * target that was made or looked at in the current task stays until that has ended.
 */
export function collectGarbageNow() {
  setFlagsFromString('--expose_gc');
  collect ??= runInNewContext('gc') as () => void;
  collect();
}
/** The same after the current task. */
export async function collectGarbage() {
  await new Promise((resolve) => setTimeout(resolve));
  collectGarbageNow();
}
