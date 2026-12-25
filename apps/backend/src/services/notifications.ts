import logger from '../config/logger';
import { Notification } from '../models/Notification';
import type { Realtime } from '../realtime/events';

interface Message {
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

/** Save a notification and push it to the person if they are online. Never throws. */
export const notify = async (userId: string, message: Message, realtime: Realtime) => {
  try {
    const saved = await Notification.create({ userId, ...message });
    realtime.toUser(userId, 'notification', publicNotification(saved));
  } catch (error) {
    logger.warn('Could not save a notification', { error: (error as Error).message });
  }
};
