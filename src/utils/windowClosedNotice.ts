import type { Notification } from '../components/common/NotificationSystem';

/** For the windows that were open for a sound of the project before. It has one id for each project. */
export const windowClosedNotice = (projectGeneration = 0): Notification => ({
  id: `window-closed-${projectGeneration}`,
  type: 'info',
  title: 'window closed',
  message: 'Another project was opened. Nothing from the open window was saved.',
});
