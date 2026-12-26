import type { AppState } from '../context/AppContext';

type Instrument = Pick<AppState, 'multisampleSettings' | 'multisampleFiles'>;

/** Whether nobody has set the loop switch yet, so that the files decide. */
export const filesDecideLoop = ({ loopSetBy }: AppState['multisampleSettings']) =>
  loopSetBy === 'files';

const inPreset = (files: AppState['multisampleFiles']) =>
  files.filter(({ included, audioBuffer }) => included !== false && audioBuffer);

/**
 * What the files say about the loop switch. It counts for the whole instrument, so it is on only when every
 * recording in the preset brought a loop of its own. No sound starts to repeat because of another one.
 */
export function loopFromFiles(files: AppState['multisampleFiles']) {
  const used = inPreset(files);
  return used.length > 0 && used.every(({ bringsLoop }) => bringsLoop);
}

/**
 * Whether one recording repeats when it is played by itself. While the files decide, that is only one that
 * brings a loop: another that is not in the preset does not start to repeat because of the rest.
 */
export const loopsByItself = (
  settings: AppState['multisampleSettings'],
  { bringsLoop }: AppState['multisampleFiles'][number],
) => settings.loopEnabled && (Boolean(bringsLoop) || !filesDecideLoop(settings));

export const ONLY_SOME_LOOP = 'Off for all, because only some of your sounds bring a loop.';
/** Whether looping is off because some recordings brought a loop and others did not. */
export const onlySomeBringLoops = ({ multisampleSettings, multisampleFiles }: Instrument) =>
  filesDecideLoop(multisampleSettings) &&
  !loopFromFiles(multisampleFiles) &&
  inPreset(multisampleFiles).some(({ bringsLoop }) => bringsLoop);

/** The project with the loop switch as its files want it. One that somebody has set is never touched. */
export function withFileLoops<T extends Instrument>(project: T): T {
  const { multisampleSettings: settings, multisampleFiles } = project;
  if (!filesDecideLoop(settings)) return project;
  const loopEnabled = loopFromFiles(multisampleFiles);
  return loopEnabled === settings.loopEnabled
    ? project
    : { ...project, multisampleSettings: { ...settings, loopEnabled } };
}
