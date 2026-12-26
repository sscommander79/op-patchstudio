import {
  isValidElement,
  lazy,
  Suspense,
  useCallback,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { useAppContext } from '../../context/AppContext';
import { useOwnedDialog } from '../../hooks/useOwnedDialog';
import { CopyToOpxy } from './CopyToOpxy';
import { InstrumentJourney, JourneyDiagram } from './InstrumentJourney';
import { MainTabs, type RecorderRequest } from './MainTabs';
import { ProjectToolbar } from './ProjectToolbar';
import { PercussionIllustration } from './PercussionIllustration';
import { useStudioAppearance } from '../../context/StudioTheme';
import {
  OpxyHeaderDisplay,
  OpxyNoteRangeArt,
  OpxyPadMapArt,
  OpxyTracksArt,
} from './opxy/OpxyLaunchArt';
import { playableInstrumentsHelp } from '../multisample/playableInstrumentsHelp';
import type { SliceSourceRequest } from '../drum/SliceAudioModal';
import { openWork } from '../../utils/openWork';

const StemRecordingModal = lazy(() =>
  import('./StemRecordingModal').then((module) => ({ default: module.StemRecordingModal })),
);
const SliceAudioModal = lazy(() =>
  import('../drum/SliceAudioModal').then((module) => ({ default: module.SliceAudioModal })),
);

type View = 'start' | 'source' | 'copy' | 'workspace';
type Topic =
  | 'overview'
  | 'instruments'
  | 'files'
  | 'loops'
  | 'hardware'
  | 'software'
  | 'capture'
  | 'library'
  | 'copy';
type Tab = 'drum' | 'multisample' | 'library';

const readStudioRoute = (): { view: View; tab?: Tab } => {
  const route = window.location.hash.replace(/^#\/studio\/?/, '').replace(/\/?(\?.*)?$/, '');
  if (route === 'source') return { view: 'source' };
  if (route === 'transfer') return { view: 'copy' };
  if (route === 'drum' || route === 'multisample' || route === 'library')
    return { view: 'workspace', tab: route };
  return { view: 'start' };
};

const routeHash = (view: View, tab?: Tab): string => {
  if (view === 'workspace') return `#/studio/${tab ?? 'drum'}`;
  if (view === 'copy') return '#/studio/transfer';
  if (view === 'source') return '#/studio/source';
  return '#/studio/overview';
};

/** Pages that are gone (devices, create, setup) open the launch page, which has taken their place. */
const normalizeStudioRoute = () => {
  if (!window.location.hash.startsWith('#/studio/')) return;
  const { view, tab } = readStudioRoute(),
    hash = routeHash(view, tab);
  if (window.location.hash !== hash) window.history.replaceState(window.history.state, '', hash);
};

interface HelpTopic {
  id: Topic;
  title: string;
  body: string;
  diagram?: 'set' | 'instrument' | 'software';
  parts?: readonly { title: string; body: string }[];
  /** The steps that the topic shows as well, as they stand on their own page. */
  steps?: ReactNode;
}
const topics: HelpTopic[] = [
  {
    id: 'overview',
    title: 'Choose a task',
    body: 'Overview has three ways to start. Drum kit: up to 24 sounds on pads. Playable instrument: one or more recordings that you play across the keys. OP-XY tracks: record the tracks of your OP-XY as separate audio files. A new kit or instrument first asks where its sounds come from.',
  },
  {
    id: 'instruments',
    body: 'Make an instrument from one or more recordings of single notes, and play it across the keys.',
    ...playableInstrumentsHelp,
  },
  {
    id: 'files',
    title: 'Audio files and recorded notes',
    diagram: 'set',
    body: 'One recording can play at different pitches across the keyboard. A set of recordings keeps more of the original instrument’s character. A file whose note is clear gets its key by itself. Choose Change to correct one. One press on the Add button adds them all. If a note already has a recording, choose whether to keep or replace it. Add supported audio files from sample packs, not presets made for another sampler.',
  },
  {
    id: 'loops',
    title: 'Holding a sound with a loop',
    body: 'A loop repeats a steady part of a recording while a key is held, so that the note can last longer than the recording. Looping reuses existing audio; it does not record more notes.',
    parts: [
      {
        title: 'When to use it',
        body: 'It is good for pads, strings and organs. Leave it off for drum hits, plucks and phrases that end by themselves.',
      },
      {
        title: 'The Looping switch',
        body: 'It counts for the whole instrument. It goes on by itself only when every file brings a loop of its own. While it is off, the loop points are kept but not heard.',
      },
      {
        title: 'A good loop',
        body: 'Choose a steady part after the beginning of the note. If you hear a click at each repeat, move the points or use the crossfade in the Trim window. If the sound swells or dips at each repeat, take a more even part or a longer one. Then let the key go and listen to how the note ends.',
      },
    ],
  },
  {
    id: 'hardware',
    title: 'Hardware synth connections',
    diagram: 'instrument',
    body: 'The app plays notes on your synth over MIDI and records the sound that comes back. So connect two things: a MIDI output of this computer to the synth, and the audio output of the synth to an input of this computer. Some synths send audio over USB, others need an audio interface. A USB MIDI connection alone carries no sound. Manual and sound-triggered recording are also available.',
  },
  {
    id: 'software',
    title: 'Software synth connections',
    diagram: 'software',
    body: 'Open the instrument in your music software and choose the sound you want. The app sends the notes there through a virtual MIDI port. The sound comes back through a virtual audio device or an audio interface that the browser can use as an input. The browser does not host the plugin. Check one note before recording a range.',
  },
  {
    id: 'capture',
    title: 'Recording and review',
    body: 'Connect first, so that the app can hear your instrument. For a whole kit or an instrument the app plays the notes over MIDI, and you listen to one test note before it starts. For one sound you play it yourself. What was recorded stays in the window until you add it. Closing the window before that asks first.',
  },
  {
    id: 'library',
    title: 'Library',
    body: 'Choose Save in an editor, then browse or search saved instruments in Library. The library is stored in this browser. Once the browser has stored the studio files, the studio also opens without a connection; hosted pages such as the feedback form still need one.',
  },
  {
    id: 'copy',
    title: 'Copy to OP-XY',
    body: 'Download for OP-XY makes a file for the device. To keep your work itself, use Back up project: it saves one file with the audio and all settings, and Open project restores it. Full-library backup and restore is not available yet.',
    steps: CopyToOpxy({}),
  },
];

/** The text of what is shown, so that the search cannot miss a word of it. */
const textOf = (node: ReactNode): string => {
  if (Array.isArray(node)) return node.map(textOf).join('');
  if (isValidElement<{ children?: ReactNode }>(node)) return textOf(node.props.children);
  return typeof node === 'string' || typeof node === 'number' ? String(node) : '';
};
/** Without the signs between words: “COM M4” finds “COM → M4”. */
const plainWords = (text: string) =>
  text
    .toLowerCase()
    .replace(/[^\p{L}\p{N}.]+/gu, ' ')
    .trim();
const topicWords = new Map(
  topics.map(({ id, title, body, steps, parts = [] }) => [
    id,
    plainWords([title, body, textOf(steps), ...parts.flatMap(Object.values)].join(' ')),
  ]),
);

// Note range shows project data; the other diagrams illustrate their workflows.
function NoteRangeDiagram({ loaded }: { loaded: number }) {
  const rows = Array.from({ length: 14 }, (_, index) => index);
  const blackRows = [1, 3, 6, 8, 10, 13];
  return (
    <svg
      className="studio-launch-diagram"
      data-launch-diagram="note-range"
      data-loaded={loaded}
      viewBox="0 0 280 112"
      preserveAspectRatio="none"
      role="img"
      aria-label={`Note range diagram: room for 24 recordings across the keyboard, ${loaded} loaded`}
    >
      <rect className="studio-launch-diagram-frame" x={1} y={1} width={278} height={110} />
      <g className="studio-launch-diagram-keys">
        {rows.map((row) => (
          <rect
            key={row}
            className={
              blackRows.includes(row) ? 'studio-launch-key-black' : 'studio-launch-key-white'
            }
            x={1}
            y={1 + row * (110 / 14)}
            width={blackRows.includes(row) ? 12 : 18}
            height={110 / 14}
          />
        ))}
      </g>
      <g className="studio-launch-diagram-grid">
        {Array.from({ length: 24 }, (_, index) => (
          <rect
            key={index}
            data-zone={index}
            data-zone-state={index < loaded ? 'loaded' : 'empty'}
            x={22 + index * (256 / 24)}
            y={1}
            width={256 / 24}
            height={110}
          />
        ))}
      </g>
      <g className="studio-launch-diagram-rows">
        {rows.slice(1).map((row) => (
          <line key={row} x1={22} x2={279} y1={1 + row * (110 / 14)} y2={1 + row * (110 / 14)} />
        ))}
      </g>
    </svg>
  );
}

const percussionNames = [
  'Bass drum',
  'Snare',
  'Hi-hat',
  'Cymbal',
  'Tom',
  'Cowbell',
  'Tambourine',
  'Shaker',
  'Claves',
  'Conga',
  'Triangle',
  'Woodblock',
] as const;

function PadMapDiagram() {
  const palette = ['blue', 'orange', 'gray', 'black', 'yellow'] as const;
  return (
    <svg
      className="studio-launch-diagram"
      data-launch-diagram="pad-map"
      viewBox="0 0 280 112"
      preserveAspectRatio="none"
      role="img"
      aria-label="Drum kit illustration: bass drum, snare and percussion on six colorful pads"
    >
      {percussionNames.slice(0, 6).map((name, index) => {
        const x = (index % 3) * 95,
          y = 6 + Math.floor(index / 3) * 54;
        return (
          <g
            key={name}
            data-pad-illustration={index}
            data-art-color={palette[index % palette.length]}
          >
            <rect className="studio-launch-pad" x={x} y={y} width={85} height={46} />
            <svg
              data-percussion={name}
              x={x + 21}
              y={y + 4}
              width={43}
              height={38}
              viewBox="0 0 40 30"
              aria-hidden="true"
            >
              <PercussionIllustration index={index} />
            </svg>
          </g>
        );
      })}
    </svg>
  );
}

function TrackRecordingDiagram() {
  return (
    <svg
      className="studio-launch-diagram"
      data-launch-diagram="tracks"
      viewBox="0 0 280 112"
      preserveAspectRatio="none"
      role="img"
      aria-label="Multitrack recording illustration: capture OP-XY tracks into separate audio lanes"
    >
      {Array.from({ length: 8 }, (_, index) => (
        <g key={index}>
          <rect
            className="studio-launch-track-lane"
            x={1}
            y={3 + index * 13}
            width={278}
            height={10}
          />
          <path
            className="studio-launch-track-wave"
            d={`M${12 + (index % 3) * 10} ${8 + index * 13} h18 l3 -3 3 6 3 -6 3 3 h${30 + (index % 4) * 18} l3 -3 3 6 3 -3 h${40 - (index % 3) * 9}`}
          />
        </g>
      ))}
      <line className="studio-launch-diagram-marker" x1={184} y1={0} x2={184} y2={108} />
    </svg>
  );
}

function Help({
  topic,
  setTopic,
  close,
}: {
  topic: Topic;
  setTopic: (topic: Topic) => void;
  close: () => void;
}) {
  const [query, setQuery] = useState('');
  const dialogRef = useRef<HTMLElement>(null);
  useOwnedDialog({ active: true, dialogRef, onClose: close });
  useEffect(() => {
    setQuery('');
  }, [topic]);
  const words = plainWords(query);
  const matches = topics.filter((item) =>
    query.trim() ? !!words && topicWords.get(item.id)!.includes(words) : item.id === topic,
  );
  return (
    <div
      className="studio-help-backdrop"
      onPointerDown={(event) => {
        if (event.target === event.currentTarget) close();
      }}
    >
      <aside
        ref={dialogRef}
        className="studio-help-panel"
        role="dialog"
        aria-modal="true"
        aria-label="Help"
        tabIndex={-1}
      >
        <div className="studio-help-heading">
          <div>
            <p className="studio-eyebrow">Help</p>
            <h2>Studio guide</h2>
          </div>
          <button
            type="button"
            data-initial-focus="true"
            className="studio-button-secondary"
            onClick={close}
          >
            Close Help
          </button>
        </div>
        <label className="studio-help-search">
          Search help
          <input type="search" value={query} onChange={(event) => setQuery(event.target.value)} />
        </label>
        <nav className="studio-help-topics" aria-label="Help topics">
          {topics.map((item) => (
            <button
              type="button"
              key={item.id}
              aria-current={item.id === topic ? 'page' : undefined}
              onClick={() => {
                setQuery('');
                setTopic(item.id);
              }}
            >
              {item.title}
            </button>
          ))}
        </nav>
        <div className="studio-help-results">
          {matches.length ? (
            matches.map((item) => (
              <article key={item.id}>
                <h3>{item.title}</h3>
                {item.diagram && <JourneyDiagram source={item.diagram} />}
                {item.steps}
                <p>{item.body}</p>
                {item.parts?.map((part) => (
                  <section key={part.title}>
                    <h4>{part.title}</h4>
                    <p>{part.body}</p>
                  </section>
                ))}
              </article>
            ))
          ) : (
            <div>
              <p>No guide matches this search. Try a sound, recording or saving topic.</p>
              <button
                type="button"
                className="studio-button-secondary"
                onClick={() => setQuery('')}
              >
                Clear search
              </button>
            </div>
          )}
        </div>
      </aside>
    </div>
  );
}

export function StudioShell({
  onRetrySave,
  themePicker,
}: {
  onRetrySave?: () => void | Promise<void>;
  themePicker?: React.ReactNode;
}) {
  const { state, dispatch } = useAppContext();
  const opxy = useStudioAppearance() === 'opxy';
  const [view, setView] = useState<View>(() => readStudioRoute().view);
  const routeRef = useRef(window.location.hash);
  const [topic, setTopic] = useState<Topic | null>(null);
  const isHelpOpen = useRef(false);
  isHelpOpen.current = !!topic;
  /** Raised by every Back and Forward. Two addresses can lead to the same view. */
  const [arrivals, setArrivals] = useState(0);
  const [notice, setNotice] = useState('');
  const [stemOpen, setStemOpen] = useState(false);
  const [stemSlice, setStemSlice] = useState<SliceSourceRequest | null>(null);
  const [recorderRequest, setRecorderRequest] = useState<RecorderRequest | null>(null);
  const nextRecorderRequestId = useRef(0);
  const contentRef = useRef<HTMLDivElement>(null);
  const guard = useCallback((action: () => void) => {
    const recorder = openWork();
    if (recorder) {
      setNotice(
        'Finish or close the open dialog before changing workspaces. Your work remains here.',
      );
      recorder.focus();
      return false;
    }
    setNotice('');
    action();
    return true;
  }, []);
  useEffect(() => {
    if (!notice) return;
    const clearWhenClosed = () => {
      if (!openWork()) setNotice('');
    };
    const observer = new MutationObserver(clearWhenClosed);
    observer.observe(document.body, { childList: true, subtree: true });
    clearWhenClosed();
    return () => observer.disconnect();
  }, [notice]);
  const openHelp = useCallback((next: Topic) => setTopic(next), []);
  const navigate = useCallback(
    (nextView: View, tab?: Tab) => {
      const hash = routeHash(nextView, tab);
      if (window.location.hash !== hash) window.history.pushState(null, '', hash);
      routeRef.current = hash;
      if (nextView !== 'workspace') setRecorderRequest(null);
      if (tab) dispatch({ type: 'SET_TAB', payload: tab });
      setView(nextView);
    },
    [dispatch],
  );
  useEffect(() => {
    normalizeStudioRoute();
    routeRef.current = window.location.hash;
    const initial = readStudioRoute();
    if (initial.tab) dispatch({ type: 'SET_TAB', payload: initial.tab });
    const syncFromHistory = () => {
      normalizeStudioRoute();
      const hash = window.location.hash;
      if (hash === routeRef.current) return;
      if (openWork()) {
        // Help over the recorder is all that Back closes there.
        if (isHelpOpen.current) setTopic(null);
        else
          setNotice(
            'Finish or close the open dialog before changing workspaces. Your work remains here.',
          );
        window.history.pushState(null, '', routeRef.current || routeHash('start'));
        return;
      }
      routeRef.current = hash;
      const next = readStudioRoute();
      setTopic(null);
      if (next.view !== 'workspace') setRecorderRequest(null);
      if (next.tab) dispatch({ type: 'SET_TAB', payload: next.tab });
      setView(next.view);
      setArrivals((count) => count + 1);
    };
    window.addEventListener('popstate', syncFromHistory);
    window.addEventListener('hashchange', syncFromHistory);
    return () => {
      window.removeEventListener('popstate', syncFromHistory);
      window.removeEventListener('hashchange', syncFromHistory);
    };
  }, [dispatch]);
  useEffect(() => {
    const openWorkspace = (event: Event) => {
      const tab = (event as CustomEvent<Tab>).detail;
      if (tab === 'drum' || tab === 'multisample' || tab === 'library')
        guard(() => navigate('workspace', tab));
    };
    window.addEventListener('opstudio-open-workspace', openWorkspace);
    return () => window.removeEventListener('opstudio-open-workspace', openWorkspace);
  }, [guard, navigate]);
  useEffect(() => {
    const listener = (event: Event) => openHelp((event as CustomEvent<Topic>).detail || 'capture');
    window.addEventListener('opstudio-open-help', listener);
    return () => window.removeEventListener('opstudio-open-help', listener);
  }, [openHelp]);
  // Read by the focus effect below without re-running it when a tool consumes the request.
  const recorderRequestRef = useRef(recorderRequest);
  useEffect(() => {
    recorderRequestRef.current = recorderRequest;
  }, [recorderRequest]);
  useEffect(() => {
    // Lazy workspaces (Library) may render their heading a few frames after navigation.
    let attempts = 0;
    let frame = 0;
    const focusHeading = () => {
      // Session recovery owns initial focus, including when it opens after this frame is queued.
      if (document.querySelector('[aria-labelledby="session-restoration-title"]')) return;
      const heading = contentRef.current?.querySelector<HTMLElement>('h1');
      if (!heading) {
        if (++attempts < 30) frame = requestAnimationFrame(focusHeading);
        return;
      }
      heading.tabIndex = -1;
      heading.focus({ preventScroll: true });
      window.scrollTo({ top: 0, behavior: 'instant' });
    };
    const recorderIsNext = view === 'workspace' && !!recorderRequestRef.current;
    let opened = !!openWork();
    if (!opened && !recorderIsNext) {
      frame = requestAnimationFrame(focusHeading);
      return () => cancelAnimationFrame(frame);
    }
    // The dialog that is open, or about to be, keeps the focus. When it closes, what opened it may
    // have gone with the previous view (the list of sources), so nothing else would
    // take the focus. The heading does then.
    const observer = new MutationObserver(() => {
      if (document.querySelector('[role="dialog"][aria-modal="true"]')) {
        opened = true;
        return;
      }
      if (!opened) return;
      observer.disconnect();
      frame = requestAnimationFrame(() => {
        if (!document.activeElement || document.activeElement === document.body) focusHeading();
      });
    });
    observer.observe(document.body, { childList: true, subtree: true });
    return () => {
      observer.disconnect();
      cancelAnimationFrame(frame);
    };
  }, [view, state.currentTab, arrivals]);
  const workspace = (tab: Tab, start?: RecorderRequest['start']) =>
    guard(() => {
      setRecorderRequest(
        start && tab !== 'library' ? { id: ++nextRecorderRequestId.current, tab, start } : null,
      );
      navigate('workspace', tab);
    });
  const multisampleCount = state.multisampleFiles.filter((sample) => sample.isLoaded).length;
  // Indices 24+ hold the unassigned review tray, which is not a pad.
  const drumCount = state.drumSamples.slice(0, 24).filter((sample) => sample?.isLoaded).length;
  const context: Topic =
    view === 'copy'
      ? 'copy'
      : view === 'source'
        ? 'instruments'
        : view === 'start'
          ? 'overview'
          : state.currentTab === 'library'
            ? 'library'
            : state.currentTab === 'multisample'
              ? 'instruments'
              : 'capture';
  const title =
    view === 'workspace'
      ? state.currentTab === 'multisample'
        ? 'Multisample editor'
        : state.currentTab === 'drum'
          ? 'Drum kit editor'
          : state.currentTab === 'library'
            ? 'Library'
            : state.currentTab === 'feedback'
              ? 'Feedback'
              : 'Support'
      : view === 'source'
        ? 'Choose source'
        : view === 'copy'
          ? 'Copy to OP-XY'
          : 'Overview';
  return (
    <div className="studio-shell">
      <header className="studio-shell-header" aria-label="Studio navigation">
        <div className="studio-shell-header-main">
          <div className="studio-shell-brand">
            {opxy && <OpxyHeaderDisplay />}
            <strong>OP–PatchStudio</strong>
            <small>Unofficial preset studio</small>
          </div>
          <nav className="studio-shell-nav studio-shell-primary-nav" aria-label="Workspace">
            <span>WORKSPACE</span>
            <button
              type="button"
              aria-current={view === 'start' ? 'page' : undefined}
              onClick={() => guard(() => navigate('start'))}
            >
              Overview
            </button>
            <button
              type="button"
              aria-current={
                view === 'workspace' && state.currentTab === 'library' ? 'page' : undefined
              }
              onClick={() => workspace('library')}
            >
              Library
            </button>
            <button
              type="button"
              aria-current={view === 'copy' ? 'page' : undefined}
              onClick={() => guard(() => navigate('copy'))}
            >
              Copy to OP-XY
            </button>
          </nav>
          <div className="studio-shell-header-meta">
            <span>LOCAL WORKSPACE</span>
            {themePicker}
            <button
              type="button"
              className="studio-button-secondary"
              onClick={() => openHelp(context)}
            >
              Help
            </button>
          </div>
        </div>
        {view !== 'start' && (
          <p className="studio-shell-location">
            <span>
              Studio / <strong>{title}</strong>
            </span>
          </p>
        )}
      </header>
      <div className="studio-shell-main">
        <div className="studio-shell-content" data-view={view} ref={contentRef}>
          {notice && (
            <p role="alert" className="studio-message studio-message-warning">
              {notice}
            </p>
          )}
          {view === 'start' && (
            <section className="studio-launch" aria-labelledby="studio-launch-title">
              <div className="studio-launch-heading">
                <div>
                  <h1 id="studio-launch-title">What are you working on?</h1>
                  <p className="studio-shell-lead">Choose a starting point.</p>
                </div>
                <p className="studio-launch-local">
                  No cloud · no account
                  <br />
                  Projects stay in this browser
                </p>
              </div>
              <div className="studio-launch-modules">
                <article
                  className="studio-launch-module"
                  data-launch-module="drum"
                  aria-labelledby="launch-drum-title"
                >
                  <div className="studio-launch-module-heading">
                    <h2 id="launch-drum-title">Drum kit</h2>
                    <p>Files, recordings or slices / 24 pads</p>
                  </div>
                  {opxy ? <OpxyPadMapArt /> : <PadMapDiagram />}
                  <div className="studio-launch-module-footer">
                    <span
                      className="studio-launch-meta"
                      data-state={drumCount ? 'loaded' : 'empty'}
                    >
                      {drumCount ? `${drumCount} / 24 pads loaded` : 'No sounds yet'}
                    </span>
                    <span className="studio-launch-actions">
                      <button
                        type="button"
                        className="studio-launch-cta"
                        onClick={() => workspace('drum')}
                      >
                        Open kit <span aria-hidden="true">→</span>
                      </button>
                    </span>
                  </div>
                </article>
                <article
                  className="studio-launch-module"
                  data-launch-module="multisample"
                  aria-labelledby="launch-multisample-title"
                >
                  <div className="studio-launch-module-heading">
                    <h2 id="launch-multisample-title">Playable instrument</h2>
                    <p>Files or recordings / play across the keys</p>
                  </div>
                  {opxy ? (
                    <OpxyNoteRangeArt loaded={Math.min(multisampleCount, 24)} />
                  ) : (
                    <NoteRangeDiagram loaded={Math.min(multisampleCount, 24)} />
                  )}
                  <div className="studio-launch-module-footer">
                    <span
                      className="studio-launch-meta"
                      data-state={multisampleCount ? 'loaded' : 'empty'}
                    >
                      {multisampleCount ? `${multisampleCount} / 24 recordings` : 'No sounds yet'}
                    </span>
                    <span className="studio-launch-actions">
                      <button
                        type="button"
                        className="studio-launch-cta"
                        onClick={() =>
                          multisampleCount
                            ? workspace('multisample')
                            : guard(() => navigate('source'))
                        }
                      >
                        {multisampleCount ? 'Open instrument' : 'Choose a source'}{' '}
                        <span aria-hidden="true">→</span>
                      </button>
                    </span>
                  </div>
                </article>
                <article
                  className="studio-launch-module"
                  data-launch-module="tracks"
                  aria-labelledby="launch-tracks-title"
                >
                  <div className="studio-launch-module-heading">
                    <h2 id="launch-tracks-title">OP-XY tracks</h2>
                    <p>Record / review / download</p>
                  </div>
                  {opxy ? <OpxyTracksArt /> : <TrackRecordingDiagram />}
                  <div className="studio-launch-module-footer">
                    <span className="studio-launch-meta">Separate audio tracks</span>
                    <span className="studio-launch-actions">
                      <button
                        type="button"
                        className="studio-launch-cta"
                        aria-label="Record OP-XY tracks"
                        onClick={() => guard(() => setStemOpen(true))}
                      >
                        Open recorder <span aria-hidden="true">→</span>
                      </button>
                    </span>
                  </div>
                </article>
              </div>
            </section>
          )}
          {view === 'source' && (
            <InstrumentJourney
              filled={multisampleCount > 0}
              onRecord={(start) => workspace('multisample', start)}
              onOpenEditor={() => workspace('multisample')}
            />
          )}
          {view === 'copy' && (
            <>
              <h1>Copy to OP-XY</h1>
              <p className="studio-shell-lead">
                First open your kit or instrument and choose Download for OP-XY. Then:
              </p>
              <CopyToOpxy />
              <section className="studio-setup-panel" aria-labelledby="project-files-title">
                <h2 id="project-files-title">Keep your project</h2>
                <p>
                  A backup is one file with your audio and all settings, to go on with later. It is
                  not for the OP-XY, and it does not hold the Library.
                </p>
                <ProjectToolbar filesOnly onRetrySave={onRetrySave} />
              </section>
            </>
          )}
          {view === 'workspace' && (
            <>
              {state.currentTab !== 'library' && (
                <h1 className="studio-visually-hidden">{title}</h1>
              )}
              {(state.currentTab === 'drum' || state.currentTab === 'multisample') && (
                <ProjectToolbar onRetrySave={onRetrySave} />
              )}
              <MainTabs
                recorderRequest={recorderRequest}
                onRecorderRequestConsumed={() => setRecorderRequest(null)}
              />
            </>
          )}
        </div>
      </div>
      {topic && <Help topic={topic} setTopic={setTopic} close={() => setTopic(null)} />}
      {stemOpen && (
        <Suspense fallback={null}>
          <StemRecordingModal
            isOpen={stemOpen}
            onClose={() => setStemOpen(false)}
            onSlice={(file) => setStemSlice({ kind: 'file', file })}
          />
        </Suspense>
      )}
      {stemSlice && (
        <Suspense fallback={null}>
          <SliceAudioModal
            isOpen
            request={stemSlice}
            existingSamples={state.drumSamples}
            projectAssets={[...state.drumSamples, ...state.multisampleFiles]}
            midiNoteMapping={state.midiNoteMapping}
            commitResult={state.sliceCommitResult}
            onClose={() => setStemSlice(null)}
            onApply={(operationId, prepared) =>
              dispatch({ type: 'COMMIT_PREPARED_SLICES', payload: { operationId, prepared } })
            }
          />
        </Suspense>
      )}
    </div>
  );
}
