import { act, fireEvent, render, renderHook, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { IDBFactory } from 'fake-indexeddb';
import { AppContextProvider, useAppContext } from '../../context/AppContext';
import { indexedDB as db } from '../../utils/indexedDB';
import { sessionStorageIndexedDB as sessions } from '../../utils/sessionStorageIndexedDB';
import { useSessionManagement } from '../../hooks/useSessionManagement';
import { LibraryPage } from '../../components/library/LibraryPage';
import { ProjectToolbar } from '../../components/common/ProjectToolbar';
import { NotificationSystem } from '../../components/common/NotificationSystem';
import { buildDeviceExportPreflight } from '../../utils/deviceExportPreflight';
import {
  legacyArchiveFixture,
  legacyLibraryFixture,
  legacySessionFixture,
} from '../fixtures/n5aLegacyStored';
import { validateMultisampleZones } from '../../utils/multisampleZones';
beforeEach(async () => {
  vi.stubGlobal('indexedDB', new IDBFactory());
  await db.init();
  sessions.resetForTesting();
});
afterEach(() => vi.unstubAllGlobals());
function Status() {
  const { state, dispatch } = useAppContext();
  return (
    <>
      <NotificationSystem notifications={state.notifications} onDismiss={() => {}} />
      <output aria-label="Derived conflicts">
        {validateMultisampleZones(state.multisampleFiles).conflicts.length}
      </output>
      <output aria-label="Export errors">
        {buildDeviceExportPreflight(state, 'multisample').errors.join(' ')}
      </output>
      <output aria-label="Preserved zones">
        {state.multisampleFiles.map((zone) => zone.name).join(', ')}
      </output>
      <button
        onClick={() =>
          dispatch({
            type: 'UPDATE_MULTISAMPLE_FILE',
            payload: { index: 1, updates: { included: false } },
          })
        }
      >
        Resolve duplicate
      </button>
    </>
  );
}
async function expectLoaded() {
  await waitFor(() => expect(screen.getByLabelText('Derived conflicts')).toHaveTextContent('1'));
  expect(screen.getByText('Loaded project has root-note conflicts')).toBeVisible();
  expect(screen.getByText(/C3.*MIDI 60.*Download for OP-XY waits until.*resolved/)).toBeVisible();
  expect(screen.getByLabelText('Preserved zones')).toHaveTextContent('legacy-a.wav, legacy-b.wav');
  expect(screen.getByLabelText('Export errors')).toHaveTextContent('Root-note conflict');
  fireEvent.click(screen.getByText('Resolve duplicate'));
  expect(screen.getByLabelText('Derived conflicts')).toHaveTextContent('0');
  expect(screen.getByLabelText('Export errors')).toBeEmptyDOMElement();
}
it('session hook restore uses the real IndexedDB loader and shows a non-destructive conflict notice', async () => {
  const fixture = legacySessionFixture();
  for (const sample of fixture.samples) await db.saveSample(sample);
  await db.saveSession(fixture.session);
  const { result } = renderHook(() => ({ ...useSessionManagement(), ...useAppContext() }), {
    wrapper: AppContextProvider,
  });
  await waitFor(() => expect(result.current.state.isSessionRestorationModalOpen).toBe(true));
  await act(async () => {
    await result.current.loadSession();
  });
  expect(result.current.state.multisampleFiles.map((zone) => zone.rootNote)).toEqual([60, 60]);
  expect(result.current.state.notifications.at(-1)?.message).toMatch(
    /C3.*MIDI 60.*Download for OP-XY waits until.*resolved/,
  );
  expect(buildDeviceExportPreflight(result.current.state, 'multisample').errors.join(' ')).toMatch(
    /Root-note conflict/,
  );
  act(() =>
    result.current.dispatch({
      type: 'UPDATE_MULTISAMPLE_FILE',
      payload: { index: 1, updates: { included: false } },
    }),
  );
  expect(validateMultisampleZones(result.current.state.multisampleFiles).conflicts).toEqual([]);
  expect(buildDeviceExportPreflight(result.current.state, 'multisample').errors).toEqual([]);
});
it('library Load goes through the real API and shows the conflict notice', async () => {
  const fixture = legacyLibraryFixture();
  await db.savePreset(fixture);
  render(
    <AppContextProvider>
      <LibraryPage />
      <Status />
    </AppContextProvider>,
  );
  fireEvent.click(await screen.findByRole('button', { name: `Load ${fixture.name}` }));
  await expectLoaded();
});
it('Open project backup imports the real archive and shows the conflict notice', async () => {
  render(
    <AppContextProvider>
      <ProjectToolbar filesOnly />
      <Status />
    </AppContextProvider>,
  );
  fireEvent.change(screen.getByLabelText('Project backup file'), {
    target: {
      files: [
        new File([legacyArchiveFixture()], 'legacy.opstudio.zip', { type: 'application/zip' }),
      ],
    },
  });
  await expectLoaded();
});
