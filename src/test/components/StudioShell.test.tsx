import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { StudioShell } from '../../components/common/StudioShell';

const studio = vi.hoisted(() => ({
  state: {
    currentTab: 'drum',
    drumSamples: [] as Array<{ isLoaded: boolean } | null>,
    multisampleFiles: [] as Array<{ isLoaded: boolean }>,
    midiNoteMapping: {},
  },
  dispatch: vi.fn((action: { type: string; payload?: unknown }) => {
    if (action.type === 'SET_TAB') studio.state.currentTab = action.payload as string;
  }),
}));

vi.mock('../../context/AppContext', () => ({ useAppContext: () => studio }));
vi.mock('../../components/common/MainTabs', () => ({
  MainTabs: ({ recorderRequest }: { recorderRequest?: unknown }) => (
    <div data-testid="main-tabs" data-recorder-request={JSON.stringify(recorderRequest ?? null)} />
  ),
}));
vi.mock('../../components/common/ProjectToolbar', () => ({
  ProjectToolbar: ({ filesOnly }: { filesOnly?: boolean }) => (
    <div data-testid="project-toolbar" data-files-only={!!filesOnly} />
  ),
}));

const recorderRequest = () =>
  JSON.parse(screen.getByTestId('main-tabs').getAttribute('data-recorder-request') ?? 'null');

describe('StudioShell presentation landmarks', () => {
  beforeEach(() => {
    studio.state.currentTab = 'drum';
    studio.state.drumSamples = [];
    studio.state.multisampleFiles = [];
    window.history.replaceState(null, '', '#/studio/overview');
    vi.stubGlobal('scrollTo', vi.fn());
  });

  it('renders compact primary and tool navigation in the application header', () => {
    render(<StudioShell />);

    expect(screen.getByRole('banner', { name: 'Studio navigation' })).toBeInTheDocument();
    expect(screen.getByRole('navigation', { name: 'Workspace' })).toBeInTheDocument();
    expect(screen.queryByRole('navigation', { name: 'Tools' })).not.toBeInTheDocument();
    expect(screen.getAllByRole('navigation')).toHaveLength(1);
    expect(screen.getByText('Unofficial preset studio')).toBeInTheDocument();
    expect(document.querySelectorAll('.studio-shell-brand')).toHaveLength(1);
    expect(screen.getByRole('button', { name: 'Overview' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Devices' })).not.toBeInTheDocument();
    expect(
      screen.getByRole('heading', { level: 1, name: 'What are you working on?' }),
    ).toBeInTheDocument();
    expect(document.querySelectorAll('[data-start-diagram]').length).toBe(0);

    expect(screen.queryByRole('button', { name: 'Create' })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Choose a source' }));

    expect(window.location.hash).toBe('#/studio/source');
    expect(
      screen.getByRole('heading', { name: 'Where will your sound come from?' }),
    ).toBeInTheDocument();
    expect(document.querySelectorAll('[data-launch-diagram]').length).toBe(0);
  });

  it('has seven buttons besides the footer: four in the header, one for each tile', () => {
    render(<StudioShell />);
    expect(
      screen
        .getAllByRole('button')
        .map((button) => button.getAttribute('aria-label') ?? button.textContent),
    ).toEqual([
      'Overview',
      'Library',
      'Copy to OP-XY',
      'Help',
      'Open kit →',
      'Choose a source →',
      'Record OP-XY tracks',
    ]);
  });

  it('renders one launch surface with three diagrammed modules', () => {
    render(<StudioShell />);

    const launch = screen.getByRole('region', { name: 'What are you working on?' });
    const modules = within(launch).getAllByRole('article');
    expect(
      modules.map((module) => within(module).getByRole('heading', { level: 2 }).textContent),
    ).toEqual(['Drum kit', 'Playable instrument', 'OP-XY tracks']);
    expect(
      modules.map((module) =>
        module.querySelector('[data-launch-diagram]')?.getAttribute('data-launch-diagram'),
      ),
    ).toEqual(['pad-map', 'note-range', 'tracks']);
    expect(
      within(launch).getByRole('img', {
        name: 'Note range diagram: room for 24 recordings across the keyboard, 0 loaded',
      }),
    ).toBeInTheDocument();
    expect(
      within(launch).getByRole('img', {
        name: 'Drum kit illustration: bass drum, snare and percussion on six colorful pads',
      }),
    ).toBeInTheDocument();
    expect(launch.querySelectorAll('[data-pad-illustration]')).toHaveLength(6);
    expect(launch.querySelectorAll('[data-percussion]')).toHaveLength(6);
    expect(launch.querySelector('[data-percussion="Bass drum"]')).toBeInTheDocument();
    expect(launch.querySelector('[data-percussion="Snare"]')).toBeInTheDocument();
    expect(
      new Set(
        Array.from(launch.querySelectorAll('[data-art-color]'), (tile) =>
          tile.getAttribute('data-art-color'),
        ),
      ).size,
    ).toBe(5);
    expect(launch.querySelector('[data-launch-diagram="pad-map"] text')).toBeNull();
    expect(launch.querySelectorAll('[data-zone]')).toHaveLength(24);
  });

  it.each([
    '#/studio/devices',
    '#/studio/devices/',
    '#/studio/devices?setup=old',
    '#/studio/create',
    '#/studio/setup',
    '#/studio/setup?task=drum',
    '#/studio/setup/',
  ])('opens the launch page for the old address %s', (route) => {
    const historyState = { restoredSetup: 'legacy' };
    window.history.replaceState(historyState, '', route);
    const historyLength = window.history.length;
    render(<StudioShell />);

    expect(
      screen.getByRole('heading', { level: 1, name: 'What are you working on?' }),
    ).toBeInTheDocument();
    expect(window.location.hash).toBe('#/studio/overview');
    expect(window.history.state).toEqual(historyState);
    expect(window.history.length).toBe(historyLength);
    expect(studio.state.currentTab).toBe('drum');
  });

  it.each([
    ['popstate', 'devices'],
    ['hashchange', 'devices'],
    ['popstate', 'create'],
    ['hashchange', 'setup'],
  ])('opens the launch page on %s to the old address %s', (event, page) => {
    render(<StudioShell />);
    fireEvent.click(screen.getByRole('button', { name: 'Copy to OP-XY' }));
    window.history.pushState(null, '', `#/studio/${page}`);
    const historyLength = window.history.length;
    fireEvent(window, new Event(event));

    expect(
      screen.getByRole('heading', { level: 1, name: 'What are you working on?' }),
    ).toBeInTheDocument();
    expect(window.location.hash).toBe('#/studio/overview');
    expect(window.history.length).toBe(historyLength);
    expect(screen.getByRole('button', { name: 'Overview' })).toHaveAttribute(
      'aria-current',
      'page',
    );
  });

  it.each([
    ['#/studio/transfer', '#/studio/transfer', 'Copy to OP-XY'],
    ['#/studio/transfer/', '#/studio/transfer', 'Copy to OP-XY'],
    ['#/studio/source?from=setup', '#/studio/source', 'Where will your sound come from?'],
  ])('keeps the address %s', (kept, address, heading) => {
    window.history.replaceState(null, '', kept);
    render(<StudioShell />);
    expect(screen.getByRole('heading', { level: 1, name: heading })).toBeInTheDocument();
    expect(window.location.hash).toBe(address);
  });

  it('opens the drum editor directly from Open kit, without a setup step', async () => {
    const { rerender } = render(<StudioShell />);
    fireEvent.click(screen.getByRole('button', { name: 'Open kit' }));
    rerender(<StudioShell />);

    expect(window.location.hash).toBe('#/studio/drum');
    expect(screen.getByRole('heading', { level: 1, name: 'Drum kit editor' })).toBeInTheDocument();
    expect(recorderRequest()).toBeNull();
  });

  it.each([
    ['Record an instrument', 'instrument'],
    ['Record one sound', 'one'],
  ])('goes from the tile to the recorder with one click on %s', (name, start) => {
    render(<StudioShell />);
    fireEvent.click(screen.getByRole('button', { name: 'Choose a source' }));
    fireEvent.click(screen.getByRole('button', { name: new RegExp(`^${name}`) }));
    expect(window.location.hash).toBe('#/studio/multisample');
    expect(recorderRequest()).toMatchObject({ tab: 'multisample', start });
  });

  it('opens an instrument that has recordings, as a kit that has sounds', () => {
    studio.state.multisampleFiles = [{ isLoaded: true }, { isLoaded: true }];
    render(<StudioShell />);
    expect(screen.getByText('2 / 24 recordings')).toHaveAttribute('data-state', 'loaded');
    expect(screen.queryByRole('button', { name: 'Choose a source' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Open instrument' }));
    expect(window.location.hash).toBe('#/studio/multisample');
    expect(recorderRequest()).toBeNull();
  });

  it('shows the four copy steps one click away, with the project files below them', () => {
    render(<StudioShell />);
    fireEvent.click(screen.getByRole('button', { name: 'Copy to OP-XY' }));
    expect(window.location.hash).toBe('#/studio/transfer');
    expect(screen.getByRole('heading', { level: 1, name: 'Copy to OP-XY' })).toBeInTheDocument();
    expect(screen.getAllByRole('listitem')).toHaveLength(4);
    expect(screen.getByTestId('project-toolbar')).toHaveAttribute('data-files-only', 'true');
    expect(screen.queryByRole('combobox')).toBeNull();
  });

  it.each([
    ['drum', 'Drum kit editor'],
    ['multisample', 'Multisample editor'],
  ])(
    'gives the %s editor a level-one heading and moves focus to it on direct navigation',
    async (tab, heading) => {
      window.history.replaceState(null, '', `#/studio/${tab}`);
      studio.state.currentTab = tab;
      render(<StudioShell />);

      const title = screen.getByRole('heading', { level: 1, name: heading });
      await waitFor(() => expect(title).toHaveFocus());
      expect(screen.getAllByRole('heading', { level: 1 })).toHaveLength(1);
    },
  );

  it('leaves the Library to supply its own single level-one heading', () => {
    studio.state.currentTab = 'library';
    window.history.replaceState(null, '', '#/studio/library');
    render(<StudioShell />);

    expect(screen.getByTestId('main-tabs')).toBeInTheDocument();
    expect(screen.queryByRole('heading', { level: 1 })).not.toBeInTheDocument();
  });

  it('counts only the 24 pads, not unassigned tray sounds, in the overview', () => {
    // 24 loaded pads plus two loaded unassigned tray sounds at indices 24 and 25.
    studio.state.drumSamples = Array.from({ length: 26 }, () => ({ isLoaded: true }));
    render(<StudioShell />);

    expect(screen.getByText('24 / 24 pads loaded')).toHaveAttribute('data-state', 'loaded');
  });

  it('includes the last actual slot in the simplified overview', () => {
    studio.state.drumSamples = Array.from({ length: 24 }, (_, index) => ({
      isLoaded: index === 23,
    }));
    render(<StudioShell />);

    expect(screen.getByText('1 / 24 pads loaded')).toBeInTheDocument();
  });

  describe('Help', () => {
    const article = () => screen.getByRole('article');
    const openHelp = () => {
      fireEvent.click(screen.getByRole('button', { name: 'Help' }));
      return within(screen.getByRole('dialog', { name: 'Help' }));
    };

    it('shows the same copy steps as the page, and finds them by their words', () => {
      window.history.replaceState(null, '', '#/studio/transfer');
      render(<StudioShell />);
      const steps = () => screen.getAllByRole('listitem').map((item) => item.textContent);
      const onPage = steps();
      const help = openHelp();
      expect(steps().slice(4)).toEqual(onPage);
      expect(article()).toHaveTextContent('Back up project');
      fireEvent.change(help.getByRole('searchbox', { name: 'Search help' }), {
        target: { value: 'usb cable' },
      });
      expect(
        help.getAllByRole('heading', { level: 3 }).map((heading) => heading.textContent),
      ).toContain('Copy to OP-XY');
    });

    it.each([
      ['#/studio/source', 'drum'],
      ['#/studio/multisample', 'multisample'],
    ])('opens on Playable instruments from %s', (address, tab) => {
      studio.state.currentTab = tab;
      window.history.replaceState(null, '', address);
      render(<StudioShell />);
      const help = openHelp();
      expect(
        help.getByRole('heading', { level: 3, name: 'Playable instruments' }),
      ).toBeInTheDocument();
      expect(help.getByRole('navigation').children).toHaveLength(9);
    });

    const titles = (help: ReturnType<typeof openHelp>) =>
      help.queryAllByRole('heading', { level: 3 }).map((heading) => heading.textContent);
    const search = (help: ReturnType<typeof openHelp>, value: string) =>
      fireEvent.change(help.getByRole('searchbox', { name: 'Search help' }), { target: { value } });

    it('has one button that closes it, in every topic, and gives the focus back', async () => {
      render(<StudioShell />);
      const opener = screen.getByRole('button', { name: 'Help' });
      opener.focus();
      const help = openHelp();
      const topics = within(help.getByRole('navigation')).getAllByRole('button');
      for (const topic of topics) {
        fireEvent.click(topic);
        expect(within(help.getByRole('article')).queryAllByRole('button')).toHaveLength(0);
      }
      fireEvent.click(help.getByRole('button', { name: 'Close Help' }));
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
      await waitFor(() => expect(opener).toHaveFocus());
    });

    it.each(['.preset', 'patch.json', 'COM', 'COM M4', 'COM → M4', 'MTP', 'Field Kit', 'eject'])(
      'finds the copy steps by “%s”, which they show',
      (words) => {
        render(<StudioShell />);
        const help = openHelp();
        search(help, words);
        expect(titles(help)).toContain('Copy to OP-XY');
      },
    );

    it('says in one topic only how a loop works, and which keys a recording plays', () => {
      window.history.replaceState(null, '', '#/studio/multisample');
      render(<StudioShell />);
      const help = openHelp();
      const text = () => help.getByRole('article').textContent!;
      fireEvent.click(help.getByRole('button', { name: 'Playable instruments' }));
      expect(text()).toContain(
        'Each one then plays its own key and the keys below it, down to the next recording. The highest one also plays all keys above it.',
      );
      expect(text()).not.toMatch(/nearest/);
      // One sentence, which says where the rest is.
      expect(text().match(/[^.]*\bloop[^.]*\./gi)).toEqual([
        expect.stringContaining('“Holding a sound with a loop”'),
      ]);
      fireEvent.click(help.getByRole('button', { name: 'Holding a sound with a loop' }));
      for (const said of [
        'good for pads, strings and organs',
        'Leave it off for drum hits',
        'whole instrument',
        'loop of its own',
        'click at each repeat',
        'crossfade',
      ])
        expect(text().split(said)).toHaveLength(2);
    });

    it('finds every step by its own words', () => {
      window.history.replaceState(null, '', '#/studio/transfer');
      render(<StudioShell />);
      const steps = screen.getAllByRole('listitem').map((item) => item.textContent!);
      expect(steps).toHaveLength(4);
      const help = openHelp();
      for (const step of steps) {
        search(help, step);
        expect(titles(help)).toEqual(['Copy to OP-XY']);
      }
      search(help, 'zzzzmissing');
      expect(titles(help)).toEqual([]);
    });

    it('clears the search with a click on any topic, also the one that is chosen', () => {
      render(<StudioShell />);
      const help = openHelp();
      for (const name of ['Choose a task', 'Library']) {
        search(help, 'zzzzmissing');
        expect(titles(help)).toEqual([]);
        fireEvent.click(within(help.getByRole('navigation')).getByRole('button', { name }));
        expect(help.getByRole('searchbox')).toHaveValue('');
        expect(titles(help)).toEqual([name]);
      }
    });

    it('closes with Back, and the heading of the page gets the focus', async () => {
      render(<StudioShell />);
      fireEvent.click(screen.getByRole('button', { name: 'Copy to OP-XY' }));
      const opener = screen.getByRole('button', { name: 'Help' });
      opener.focus();
      openHelp();
      window.history.replaceState(null, '', '#/studio/overview');
      fireEvent(window, new PopStateEvent('popstate'));
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
      const heading = screen.getByRole('heading', { level: 1, name: 'What are you working on?' });
      await waitFor(() => expect(heading).toHaveFocus());
      await new Promise((resolve) => setTimeout(resolve, 50));
      expect(heading).toHaveFocus();
    });
  });
});
