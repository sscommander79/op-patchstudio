import type { Notification } from '../components/common/NotificationSystem';

/** For a window that was open for a sound of the project before. */
export const windowClosedNotice = (): Notification => ({
  id: crypto.randomUUID(),
  type: 'info',
  title: 'window closed',
  message: 'Another project was opened. Nothing from the open window was saved.',
});
