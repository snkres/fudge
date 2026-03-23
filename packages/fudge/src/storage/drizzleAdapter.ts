import { eq, and, desc, lt } from 'drizzle-orm';
import { pgTable, text, timestamp, jsonb, boolean } from 'drizzle-orm/pg-core';

import type { StorageAdapter } from './StorageAdapter.js';
import type { ChannelId, NotificationPreference, NotificationRecord, NotificationStatus, ProviderId } from '../types/index.js';

/**
 * MVP schema (for Postgres).
 * This will later move behind CLI-generated schemas (Phase 6).
 */
export const fudgeNotifications = pgTable('fudge_notifications', {
  id: text('id').primaryKey(),
  userId: text('user_id').notNull(),
  channel: text('channel').notNull(),
  type: text('type').notNull(),
  templateId: text('template_id').notNull(),
  status: text('status').notNull(),
  providerId: text('provider_id'),
  providerMessageId: text('provider_message_id'),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  readAt: timestamp('read_at', { withTimezone: true }),
  deletedAt: timestamp('deleted_at', { withTimezone: true }),
  metadata: jsonb('metadata'),
});

export const fudgeNotificationPreferences = pgTable('fudge_notification_preferences', {
  userId: text('user_id').primaryKey(),
  globalOptOut: boolean('global_opt_out').notNull().default(false),
  channelOptOut: jsonb('channel_opt_out'),
  typeOptOut: jsonb('type_opt_out'),
});

export interface DrizzleFudgeSchema {
  notificationsTable: typeof fudgeNotifications;
  preferencesTable: typeof fudgeNotificationPreferences;
}

export function drizzleAdapter(db: any, schema: DrizzleFudgeSchema = {
  notificationsTable: fudgeNotifications,
  preferencesTable: fudgeNotificationPreferences,
}): StorageAdapter {
  const notifications = schema.notificationsTable;
  const preferences = schema.preferencesTable;

  async function createNotification(input: {
    id: string;
    userId: string;
    channel: ChannelId;
    type: string;
    templateId: string;
    status: NotificationStatus;
    providerId?: ProviderId;
    providerMessageId?: string;
    metadata?: Record<string, unknown>;
  }): Promise<NotificationRecord> {
    const rows = await db
      .insert(notifications)
      .values({
        id: input.id,
        userId: input.userId,
        channel: input.channel,
        type: input.type,
        templateId: input.templateId,
        status: input.status,
        providerId: input.providerId,
        providerMessageId: input.providerMessageId ?? null,
        metadata: input.metadata ?? null,
      })
      .onConflictDoUpdate({
        target: [notifications.id],
        set: {
          status: input.status,
          providerId: input.providerId,
          providerMessageId: input.providerMessageId ?? null,
          metadata: input.metadata ?? null,
        },
      })
      .returning();

    return rows[0] as NotificationRecord;
  }

  async function getNotification(notificationId: string): Promise<NotificationRecord | null> {
    const rows = await db
      .select()
      .from(notifications)
      .where(eq(notifications.id, notificationId))
      .limit(1);

    return rows[0] ?? null;
  }

  async function queryNotifications(params: {
    userId: string;
    channel?: ChannelId;
    status?: NotificationStatus;
    cursor?: string | null;
    limit?: number;
  }): Promise<{ items: NotificationRecord[]; nextCursor?: string | null }> {
    const limit = params.limit ?? 20;

    // MVP cursor: treat cursor as an ISO timestamp for `createdAt` pagination.
    const cursorDate = params.cursor ? new Date(params.cursor) : null;

    const conditions = [eq(notifications.userId, params.userId)];
    if (params.channel) conditions.push(eq(notifications.channel, params.channel));
    if (params.status) conditions.push(eq(notifications.status, params.status));
    if (cursorDate) conditions.push(lt(notifications.createdAt, cursorDate));

    const where = and(...conditions);

    const rows = await db
      .select()
      .from(notifications)
      .where(where)
      .orderBy(desc(notifications.createdAt))
      .limit(limit + 1);

    const items = rows.slice(0, limit) as NotificationRecord[];
    if (rows.length <= limit) return { items, nextCursor: null };

    const last = rows[items.length - 1] as NotificationRecord;
    const nextCursor = last.createdAt ? new Date(last.createdAt).toISOString() : null;
    return { items, nextCursor };
  }

  async function markRead(notificationId: string): Promise<void> {
    await db
      .update(notifications)
      .set({
        status: 'read',
        readAt: new Date(),
      })
      .where(eq(notifications.id, notificationId));
  }

  async function softDelete(notificationId: string): Promise<void> {
    await db
      .update(notifications)
      .set({
        status: 'deleted',
        deletedAt: new Date(),
      })
      .where(eq(notifications.id, notificationId));
  }

  async function getPreferences(userId: string): Promise<NotificationPreference> {
    const rows = await db
      .select()
      .from(preferences)
      .where(eq(preferences.userId, userId))
      .limit(1);

    const row = rows[0];
    if (!row) {
      return {
        userId,
        globalOptOut: false,
        channelOptOut: {},
        typeOptOut: {},
      };
    }

    return {
      userId,
      globalOptOut: row.globalOptOut ?? false,
      channelOptOut: (row.channelOptOut ?? {}) as NotificationPreference['channelOptOut'],
      typeOptOut: (row.typeOptOut ?? {}) as NotificationPreference['typeOptOut'],
    };
  }

  async function setPreferences(userId: string, prefs: NotificationPreference): Promise<void> {
    await db
      .insert(preferences)
      .values({
        userId,
        globalOptOut: prefs.globalOptOut ?? false,
        channelOptOut: prefs.channelOptOut ?? {},
        typeOptOut: prefs.typeOptOut ?? {},
      })
      .onConflictDoUpdate({
        target: [preferences.userId],
        set: {
          globalOptOut: prefs.globalOptOut ?? false,
          channelOptOut: prefs.channelOptOut ?? {},
          typeOptOut: prefs.typeOptOut ?? {},
        },
      });
  }

  async function upsertPreferences(userId: string, patch: Partial<NotificationPreference>): Promise<void> {
    const current = await getPreferences(userId);
    const next: NotificationPreference = {
      ...current,
      ...patch,
      userId,
    };
    await setPreferences(userId, next);
  }

  return {
    createNotification,
    getNotification,
    queryNotifications,
    markRead,
    softDelete,
    getPreferences,
    setPreferences: (userId, prefs) => setPreferences(userId, prefs),
    upsertPreferences: (userId, patch) => upsertPreferences(userId, patch),
  };
}

