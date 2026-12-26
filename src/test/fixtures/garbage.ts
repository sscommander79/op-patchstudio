import { setFlagsFromString } from 'node:v8';
import { runInNewContext } from 'node:vm';

let engine: { collect: () => void; finishCompiling: () => void } | undefined;
function prepare() {
  setFlagsFromString('--expose_gc');
  setFlagsFromString('--allow-natives-syntax');
  return {
    collect: runInNewContext('gc') as () => void,
    finishCompiling: runInNewContext('() => { %FinalizeOptimization(); }') as () => void,
  };
}
/**
 * Really collects garbage, so that a `WeakRef` tells whether anything still holds its target. A
 * target that was made or looked at in the current task stays until that has ended.
 *
 * V8 optimises functions on other threads. Until such a job is done it holds the function, and with
 * that every variable that the function can see, which is not a hold of the program. So these jobs
 * are finished first. That happens within this call: no code of the program runs meanwhile, and
 * whatever the program holds, however briefly, is still found.
 */
export function collectGarbageNow() {
  engine ??= prepare();
  engine.finishCompiling();
  // Finished jobs are cleared away on another thread as well. The second time waits for that.
  engine.finishCompiling();
  engine.collect();
}
/** The same after the current task. */
export async function collectGarbage() {
  await new Promise((resolve) => setTimeout(resolve));
  collectGarbageNow();
}
