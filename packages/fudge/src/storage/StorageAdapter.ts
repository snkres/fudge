import type { ChannelId, NotificationPreference, NotificationRecord, NotificationStatus, ProviderId } from '../types/index.js';

export interface CreateNotificationInput {
  id: string;
  userId: string;
  channel: ChannelId;
  type: string;
  templateId: string;
  status: NotificationStatus;
  providerId?: ProviderId;
  providerMessageId?: string;
  metadata?: Record<string, unknown>;
}

export interface QueryNotificationsParams {
  userId: string;
  channel?: ChannelId;
  status?: NotificationStatus;
  /**
   * Cursor-based pagination token.
   * MVP: treated as an opaque string by the adapter.
   */
  cursor?: string | null;
  limit?: number;
}

export interface QueryNotificationsResult {
  items: NotificationRecord[];
  nextCursor?: string | null;
}

export interface StorageAdapter {
  createNotification(input: CreateNotificationInput): Promise<NotificationRecord>;
  getNotification(notificationId: string): Promise<NotificationRecord | null>;
  queryNotifications(params: QueryNotificationsParams): Promise<QueryNotificationsResult>;

  markRead(notificationId: string): Promise<void>;
  softDelete(notificationId: string): Promise<void>;

  getPreferences(userId: string): Promise<NotificationPreference>;
  setPreferences(userId: string, prefs: NotificationPreference): Promise<void>;
  upsertPreferences(userId: string, patch: Partial<NotificationPreference>): Promise<void>;
}

