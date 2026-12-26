import { useEffect, useId, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import type { AutoSampleSettings } from '../../audio/recording/autoSampler';
import { severalSounds, type RunningSounds } from '../../audio/recording/severalSounds';
import {
  LONGEST_TEXT,
  isBlank,
  nextRow,
  planOf,
  type SoundText,
} from '../../audio/recording/soundList';
import {
  SOUND_PLAN_LIMITS,
  soundPlanProblems,
  type SoundPlanProblem,
  type SoundSpace,
} from '../../audio/recording/soundPlan';
import { isInTopDialog, useInTopDialog } from '../../hooks/useOwnedDialog';
import { useSeveralSounds } from '../../hooks/useSeveralSounds';
import { ignoreHeldEnter } from '../../utils/ignoreHeldEnter';
import { noControlHasFocus } from '../../utils/noControlHasFocus';
import { openAdvanced } from '../../utils/openAdvanced';
import { durationText } from '../../utils/durationText';

const { fewestSounds, mostSounds } = SOUND_PLAN_LIMITS;
const HIDDEN = 'The recording stops when this window or tab is hidden.';

/** Whether one sound is recorded into the project, or several into the library. */
export function SoundCountChoice({ disabled }: { disabled: boolean }) {
  const { chosen } = useSeveralSounds();
  return (
    <fieldset className="studio-sounds-choice" disabled={disabled}>
      <legend>What do you want to record?</legend>
      {[false, true].map((several) => (
        <label key={String(several)}>
          <input
            type="radio"
            name="sound-count"
            checked={chosen === several}
            onChange={() => severalSounds.choose(several)}
          />{' '}
          {several ? 'Several sounds, each as a preset of its own' : 'One sound for this project'}
        </label>
      ))}
    </fieldset>
  );
}

function SoundField({
  field,
  sound,
  value,
  problem,
  onChange,
}: {
  field: SoundText;
  sound: number;
  value: string;
  problem?: string;
  onChange: (value: string) => void;
}) {
  const problemId = useId(),
    label = { name: 'Name', program: 'Program', bankMsb: 'Bank MSB', bankLsb: 'Bank LSB' }[field];
  return (
    <label data-sound-field={`${sound}:${field}`}>
      {label}
      {/* As text, because a number field tells nothing about what it cannot read. */}
      <input
        type="text"
        inputMode={field === 'name' ? undefined : 'numeric'}
        autoComplete="off"
        maxLength={LONGEST_TEXT}
        aria-label={`${label} of sound ${sound + 1}`}
        aria-invalid={!!problem}
        aria-describedby={problem ? problemId : undefined}
        value={value}
        onChange={(event) => onChange(event.target.value)}
      />
      {problem && <small id={problemId}>{problem}</small>}
    </label>
  );
}

interface Plan {
  settings: AutoSampleSettings;
  space: SoundSpace;
}
const useSoundPlan = ({ settings, space }: Plan) => {
  const { list, running, summary } = useSeveralSounds(),
    plan = planOf(list);
  return { list, running, summary, plan, problems: soundPlanProblems(plan, settings, space) };
};
const fieldOf = ({ sound, field }: Pick<SoundPlanProblem, 'sound' | 'field'>) =>
  `[data-sound-field="${sound === undefined ? '' : `${sound}:`}${field}"] input`;

/** The sounds that are recorded one after another, and how the instrument changes between them. */
export function SoundList({
  refused,
  ...planned
}: Plan & {
  /** Start was pressed with something wrong. */
  refused: boolean;
}) {
  const { list, running, problems } = useSoundPlan(planned),
    { settings } = planned,
    { rows, changeBy } = list,
    byHand = changeBy === 'hand';
  const sectionRef = useRef<HTMLElement>(null),
    loadingProblemId = useId(),
    /** The row whose name gets the focus once it is there. */
    focusRowRef = useRef<number | undefined>(undefined);
  useLayoutEffect(() => {
    const sound = focusRowRef.current;
    focusRowRef.current = undefined;
    if (sound !== undefined)
      sectionRef.current?.querySelector<HTMLElement>(fieldOf({ sound, field: 'name' }))?.focus();
  });
  const at = (sound: number | undefined, field: SoundPlanProblem['field']) => {
    const found = problems.find((one) => one.sound === sound && one.field === field);
    return found && (refused || !isBlank(list, found)) ? found.message : undefined;
  };
  const loadingProblem = at(undefined, 'loading');
  return (
    <section ref={sectionRef} className="studio-sounds" aria-label="Sounds to record">
      <fieldset disabled={!!running}>
        <legend>How does the instrument change to the next sound?</legend>
        <label>
          <input
            type="radio"
            name="sound-change"
            checked={!byHand}
            onChange={() =>
              severalSounds.changeList((now) => ({ ...now, changeBy: 'program' as const }))
            }
          />{' '}
          The app sends a program change
        </label>
        <label>
          <input
            type="radio"
            name="sound-change"
            checked={byHand}
            onChange={() =>
              severalSounds.changeList((now) => ({ ...now, changeBy: 'hand' as const }))
            }
          />{' '}
          I change the sound by hand
        </label>
        {!byHand && (
          <>
            <p>
              Programs count from 1 to 128 and are sent on MIDI channel {settings.channel}. If your
              instrument counts from 0, enter its number plus 1.
            </p>
            <div className="studio-guided-fields">
              <label data-sound-field="loading">
                Loading time
                <input
                  type="text"
                  inputMode="decimal"
                  autoComplete="off"
                  maxLength={LONGEST_TEXT}
                  aria-label="Loading time"
                  aria-invalid={!!loadingProblem}
                  aria-describedby={loadingProblemId}
                  value={list.loading}
                  onChange={({ target: { value } }) =>
                    severalSounds.changeList((now) => ({ ...now, loading: value }))
                  }
                />
                <small id={loadingProblemId}>
                  {loadingProblem ?? 'seconds the instrument gets to load each sound'}
                </small>
              </label>
            </div>
            <label>
              <input
                type="checkbox"
                checked={list.banks}
                onChange={({ target: { checked } }) =>
                  severalSounds.changeList((now) => ({ ...now, banks: checked }))
                }
              />{' '}
              Select a bank as well
            </label>
          </>
        )}
      </fieldset>
      <fieldset disabled={!!running}>
        <legend>
          Sounds ({rows.length} of at most {mostSounds})
        </legend>
        <ol>
          {rows.map((row, sound) => (
            <li key={row.key}>
              {(
                [
                  'name',
                  ...(byHand ? [] : (['program'] as const)),
                  ...(byHand || !list.banks ? [] : (['bankMsb', 'bankLsb'] as const)),
                ] as const
              ).map((field) => (
                <SoundField
                  key={field}
                  field={field}
                  sound={sound}
                  value={row[field]}
                  problem={at(sound, field)}
                  onChange={(value) => severalSounds.changeRow(row.key, { [field]: value })}
                />
              ))}
              <button
                type="button"
                aria-label={`Remove sound ${sound + 1}${row.name.trim() && `, ${row.name.trim()}`}`}
                disabled={rows.length <= fewestSounds}
                onKeyDown={ignoreHeldEnter}
                onClick={() => {
                  focusRowRef.current = Math.min(sound, rows.length - 2);
                  severalSounds.changeList((now) => ({
                    ...now,
                    rows: now.rows.filter(({ key }) => key !== row.key),
                  }));
                }}
              >
                Remove
              </button>
            </li>
          ))}
        </ol>
        <button
          type="button"
          disabled={rows.length >= mostSounds}
          onKeyDown={ignoreHeldEnter}
          onClick={() => {
            focusRowRef.current = rows.length;
            severalSounds.changeList((now) => ({
              ...now,
              rows: [...now.rows, nextRow(now.rows)],
            }));
          }}
        >
          Add a sound
        </button>
      </fieldset>
    </section>
  );
}

/** What will happen with these sounds, and the run while it is going on. */
export function SeveralSoundsRun({
  notes,
  describeNote,
  settingsProblem,
  blocked,
  refused,
  onRefused,
  onStart,
  startText,
  ...planned
}: Plan & {
  /** The notes of each sound. Empty when the range is not valid. */
  notes: readonly number[];
  describeNote: (note: number) => string;
  /** What is wrong with one of the numbers that all sounds share. It is told elsewhere. */
  settingsProblem?: string;
  blocked: boolean;
  refused: boolean;
  onRefused: (refused: boolean) => void;
  onStart: () => void;
  startText: string;
}) {
  const { list, running, summary, plan, problems } = useSoundPlan(planned),
    { settings } = planned,
    { rows, changeBy } = list,
    problem = settingsProblem ?? problems[0]?.message,
    byHand = changeBy === 'hand',
    loadingSeconds = plan.changeBy === 'program' ? plan.loadingSeconds : 0,
    seconds =
      rows.length *
      (loadingSeconds +
        notes.length * (settings.holdSeconds + settings.tailSeconds + settings.settleSeconds));
  const sectionRef = useRef<HTMLElement>(null);
  // Behind a dialog nobody hears it, so it is told when that has gone.
  const inTop = useInTopDialog(sectionRef),
    [told, setTold] = useState(''),
    toTell = running
      ? announcement(running)
      : // It is not taken away while it may still be read aloud.
        told && told === summary?.reasonTold
        ? told
        : '';
  if (inTop && told !== toTell) setTold(toTell);
  const isReasonTold = inTop && !!running?.ending && told === running.ending;
  useEffect(() => {
    if (isReasonTold) severalSounds.reasonTold();
  }, [isReasonTold]);
  const isRunning = !!running,
    summaryId = summary?.id,
    before = useRef({ isRunning, summaryId });
  useLayoutEffect(() => {
    const { current } = before;
    before.current = { isRunning, summaryId };
    // A run that did not begin leaves no summary, which would take the focus of its Stop button.
    if (!current.isRunning || isRunning || current.summaryId !== summaryId) return;
    if (noControlHasFocus() && isInTopDialog(sectionRef.current)) sectionRef.current?.focus();
  }, [isRunning, summaryId]);
  useEffect(() => {
    if (!problem) onRefused(false);
  }, [onRefused, problem]);
  const showProblem = () => openAdvanced(sectionRef.current, fieldOf(problems[0]));
  const begin = () => {
    if (!problem) {
      onStart();
      return;
    }
    onRefused(true);
    if (!settingsProblem) showProblem();
  };
  return (
    <section ref={sectionRef} tabIndex={-1} className="studio-sounds" aria-label="Several sounds">
      {/* Always there, because only a change in it is told. */}
      <p className="studio-sounds-told" aria-live="polite" data-sounds-announcement>
        {told}
      </p>
      {running ? (
        <SoundRun running={running} notes={notes} describeNote={describeNote} />
      ) : (
        <>
          {settingsProblem ? null : problem ? (
            <p role={refused ? 'alert' : undefined} data-sounds-problem>
              {problem}{' '}
              <button type="button" onClick={showProblem}>
                Open it
              </button>
            </p>
          ) : (
            <p data-sounds-plan>
              Records {rows.length} sounds with {notes.length} note{notes.length === 1 ? '' : 's'}{' '}
              each, from {describeNote(notes[0])} to {describeNote(notes[notes.length - 1])}. This
              takes {settings.stopWhenFaded ? 'at most ' : ''}about {durationText(seconds)}, plus
              short waits before the notes
              {byHand ? ' and the time you need to change the sound' : ''}.
            </p>
          )}
          <p>
            Each sound becomes a preset of its own in the Library. The open project is not changed.
          </p>
          {byHand && (
            <p>
              <strong>
                Select {rows[0].name.trim() ? `“${rows[0].name.trim()}”` : 'the first sound'} on
                your instrument before you start.
              </strong>{' '}
              After each sound the recording waits until you have changed to the next one.
            </p>
          )}
          <p>Keep this window visible until everything is recorded. {HIDDEN}</p>
          <div className="studio-action-row">
            <button
              type="button"
              className="studio-button-primary"
              disabled={blocked}
              data-start
              onKeyDown={ignoreHeldEnter}
              onClick={begin}
            >
              {startText}
            </button>
          </div>
        </>
      )}
    </section>
  );
}

function stepText(
  { progress, names }: RunningSounds,
  notes: readonly number[],
  describeNote: (note: number) => string,
): ReactNode {
  const name = `“${names[progress.sound]}”`;
  switch (progress.step) {
    case 'opening-input':
      return 'Opening the audio input…';
    case 'loading':
      return `${name} was selected. Waiting for the instrument to load it…`;
    case 'change-by-hand':
      return `Change the sound on your instrument to ${name}.`;
    case 'waiting-for-quiet':
      return `Waiting for the input to become quiet before ${describeNote(progress.note)}…`;
    case 'recording': {
      const { playedNotes, totalNotes } = progress,
        note = notes[playedNotes];
      if (playedNotes >= totalNotes) return `All ${totalNotes} notes were played.`;
      return `Recording note ${playedNotes + 1} of ${totalNotes}${note === undefined ? '' : `, ${describeNote(note)}`}…`;
    }
    case 'saving':
      return `Saving ${name} in the Library…`;
    case 'checking-notes':
      return `${name} is saved. Listening to its notes…`;
  }
}
/** What is told aloud: each sound once, and what the user has to do. Never the single notes. */
function announcement({
  progress: { step, sound },
  names,
  changeBy,
  stopping,
  ending,
  isRefusal,
}: RunningSounds) {
  const name = `“${names[sound]}”`;
  if (ending) return isRefusal ? '' : ending;
  if (stopping) return 'Stopping the recording.';
  if (step === 'change-by-hand')
    return `Change the sound on your instrument to ${name}, then press “I have changed it, go on”.`;
  // The next sound is not recorded before the user has changed it.
  if (step === 'opening-input' && changeBy === 'hand' && sound > 0) return '';
  return `Recording sound ${sound + 1} of ${names.length}, ${name}.`;
}

function SoundRun({
  running,
  notes,
  describeNote,
}: {
  running: RunningSounds;
  notes: readonly number[];
  describeNote: (note: number) => string;
}) {
  const { progress, names, sounds, stopping, ending } = running,
    asks = progress.step === 'change-by-hand' && !stopping && !ending,
    saved = sounds.filter((sound) => sound?.status === 'saved').length;
  const goOnRef = useRef<HTMLButtonElement>(null),
    stopRef = useRef<HTMLButtonElement>(null),
    /** Whether the focus was led to the question that is asked now. */
    ledRef = useRef(false),
    inTop = useInTopDialog(stopRef);
  useLayoutEffect(() => {
    if (!asks) ledRef.current = false;
    // It can come up behind a dialog. Then this waits until that has gone.
    if (!isInTopDialog(stopRef.current)) return;
    if (asks && !ledRef.current) {
      ledRef.current = true;
      goOnRef.current?.focus();
    }
    // The button that was pressed last has gone.
    else if (noControlHasFocus()) stopRef.current?.focus();
  }, [asks, inTop]);
  return (
    <div className="studio-sounds-run" role="group" aria-label="Recording several sounds">
      <h4>
        Sound {progress.sound + 1} of {names.length}: “{names[progress.sound]}”
      </h4>
      <p data-sounds-step>
        {ending
          ? `${ending} Closing the audio input…`
          : stopping
            ? 'Stopping…'
            : stepText(running, notes, describeNote)}
      </p>
      {asks && (
        <button
          ref={goOnRef}
          type="button"
          className="studio-button-primary"
          onKeyDown={ignoreHeldEnter}
          onClick={severalSounds.soundChanged}
        >
          I have changed it, go on
        </button>
      )}
      <p>
        {saved > 0 && `${saved} sound${saved === 1 ? ' is' : 's are'} saved so far. `}
        {HIDDEN} {asks && 'If the sound is in other software, put both windows next to each other.'}
      </p>
      <button
        ref={stopRef}
        type="button"
        className={asks ? undefined : 'studio-button-primary'}
        aria-disabled={stopping || undefined}
        onKeyDown={ignoreHeldEnter}
        onClick={severalSounds.stop}
      >
        Stop recording
      </button>
      <p>
        Stop keeps the sounds that are already saved. A sound that is still being recorded is not
        kept. A sound that is being saved may still be finished, and the summary shows whether it
        was.
      </p>
    </div>
  );
}
