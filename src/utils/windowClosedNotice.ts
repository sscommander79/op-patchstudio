import type { Notification } from '../components/common/NotificationSystem';
import type { AppState } from '../context/AppContext';

/** For the windows that were open for a sound of the project before. It has one id for each project. */
export const windowClosedNotice = (projectGeneration = 0): Notification => ({
  id: `window-closed-${projectGeneration}`,
  type: 'info',
  title: 'window closed',
  message: 'Another project was opened. Nothing from the open window was saved.',
});

/**
 * Whether the project has refused what was meant for the project with this number, because another one is
 * open. A reset gives the project a new number as well, but nothing is refused in it.
 */
export const wasRefused = (state: AppState, askedFor: number) => {
  const { projectGeneration = 0, notifications } = state;
  return (
    projectGeneration !== askedFor &&
    notifications.some(({ id }) => id === windowClosedNotice(projectGeneration).id)
  );
};
