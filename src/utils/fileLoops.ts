import type { AppState } from '../context/AppContext';

type Settings = AppState['multisampleSettings'];

/** Whether nobody has set the loop switch yet, so that the files decide. */
export const filesDecideLoop = ({ loopSetBy }: Settings) =>
  loopSetBy === 'files' || loopSetBy === 'mixed';

/**
 * The switch counts for the whole instrument, and a new one starts without a loop. It goes on by itself
 * only when every sound brings a loop of its own. One sound without a loop turns it off again, so that no
 * sound starts to repeat because of another one. A switch that somebody has set is never touched.
 *
 * `own` says for each sound that was added whether it brought a loop, and `others` is how many there are
 * besides them.
 */
export function withFileLoops(settings: Settings, others: number, own: boolean[]): Settings {
  if (!own.length || !filesDecideLoop(settings)) return settings;
  const all = own.every(Boolean),
    before = others > 0 && (settings.loopSetBy === 'mixed' ? 'mixed' : settings.loopEnabled),
    mixed = (!all && own.some(Boolean)) || (others > 0 && before !== all),
    loopEnabled = all && !mixed,
    loopSetBy = mixed ? 'mixed' : 'files';
  return loopEnabled === settings.loopEnabled && loopSetBy === settings.loopSetBy
    ? settings
    : { ...settings, loopEnabled, loopSetBy };
}
