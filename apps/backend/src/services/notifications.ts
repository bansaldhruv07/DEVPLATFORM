import logger from '../config/logger';
import { Notification } from '../models/Notification';
import { User } from '../models/User';
import type { Realtime } from '../realtime/events';

export const NOTIFICATION_CATEGORIES = ['jobs', 'projects', 'tasks', 'analyses', 'repositories'] as const;
export type NotificationCategory = (typeof NOTIFICATION_CATEGORIES)[number];

interface Message {
  /** What it is about, so that a person can turn that kind off. */
  category: NotificationCategory;
  tone?: 'good' | 'bad' | 'info';
  title: string;
  body?: string;
  link?: string;
}

export const publicNotification = (n: InstanceType<typeof Notification>) => ({
  id: n.id as string,
  tone: n.tone,
  title: n.title,
  body: n.body,
  link: n.link,
  read: Boolean(n.readAt),
  createdAt: n.get('createdAt'),
});

/**
 * Save a notification and push it to the person if they are online, unless they have
 * turned that kind off. Never throws.
 */
export const notify = async (userId: string, message: Message, realtime: Realtime) => {
  try {
    const { category, ...fields } = message;
    if (await User.exists({ _id: userId, mutedNotifications: category })) return;
    const saved = await Notification.create({ userId, ...fields });
    realtime.toUser(userId, 'notification', publicNotification(saved));
  } catch (error) {
    logger.warn('Could not save a notification', { error: (error as Error).message });
  }
};
