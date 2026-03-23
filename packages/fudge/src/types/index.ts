import type { ZodIssue } from 'zod';

export type ChannelId = 'email' | 'sms' | 'push' | 'socket' | 'inApp';

export type ProviderId = string;

export type HookName =
  | 'beforeSend'
  | 'afterSend'
  | 'onFailure'
  | 'onRetry'
  | 'beforeQueue'
  | 'afterQueue'
  | 'onPreferenceCheck'
  | 'onTemplateRender'
  | 'onSuppressed';

export type NotificationStatus =
  | 'queued'
  | 'sent'
  | 'failed'
  | 'read'
  | 'suppressed'
  | 'deleted';

export interface TemplateDefinition<TVariables extends Record<string, unknown> = Record<string, unknown>> {
  id: string;
  subject?: string;
  body: string;
  shortBody?: string;
  overrides?: Partial<
    Record<
      ChannelId,
      {
        subject?: string;
        body?: string;
        shortBody?: string;
      }
    >
  >;
  /**
   * Variable slots expected by this template.
   * This is primarily used for TypeScript autocomplete after `fudge generate types`.
   */
  variables?: TVariables;
}

export interface NotificationPreference {
  userId: string;
  globalOptOut?: boolean;
  channelOptOut?: Partial<Record<ChannelId, boolean>>;
  /**
   * Opt out per template/type.
   * We treat `template.id` as the "type" key for v1.
   */
  typeOptOut?: Partial<Record<string, boolean>>;
}

export interface NotificationRecord {
  id: string;
  userId: string;
  channel: ChannelId;
  type: string;
  templateId: string;
  status: NotificationStatus;
  providerId?: ProviderId;
  providerMessageId?: string;
  createdAt: Date;
  readAt?: Date | null;
  deletedAt?: Date | null;
  /**
   * Arbitrary metadata for debugging and downstream features.
   */
  metadata?: Record<string, unknown>;
}

export interface NotificationPayload<TVariables extends Record<string, unknown> = Record<string, unknown>> {
  to: string | string[];
  template: {
    id: string;
    variables: TVariables;
  };
  /**
   * Optional channel override for this call.
   */
  channels?: ChannelId[];
  /**
   * Optional provider override per channel for this call.
   */
  providers?: Partial<Record<ChannelId, ProviderId>>;
  options?: {
    /**
     * If set, prefer queued delivery.
     * (MVP: queue is always used when configured; this flag exists for forward compatibility.)
     */
    queue?: boolean;
    scheduleAt?: number; // epoch ms
    priority?: number;
    /**
     * If set, run delivery synchronously (bypass the queue).
     * Queue is still recommended for retries and observability.
     */
    direct?: boolean;
  };
}

export interface ProviderSendInput<TVariables extends Record<string, unknown> = Record<string, unknown>> {
  to: string;
  channel: ChannelId;
  templateId: string;
  subject?: string;
  body: string;
  shortBody?: string;
  variables: TVariables;
  metadata?: Record<string, unknown>;
}

export interface Provider {
  id: ProviderId;
  channel: ChannelId;
  send: (input: ProviderSendInput, providerConfig: unknown) => Promise<{ providerMessageId?: string }>;
  /**
   * Plugin-defined config required by this provider.
   * Used to validate config and to load providerConfig at runtime.
   */
  configKey?: string;
}

export interface Channel<TPayload = unknown> {
  id: ChannelId;
  send: (payload: TPayload, provider: Provider, providerConfig: unknown) => Promise<unknown>;
}

export interface HookContextBase {
  notificationId: string;
}

export interface BeforeSendContext extends HookContextBase {
  to: string;
  channel: ChannelId;
  templateId: string;
}

export interface AfterSendContext extends HookContextBase {
  to: string;
  channel: ChannelId;
  templateId: string;
  providerMessageId?: string;
}

export interface OnFailureContext extends HookContextBase {
  to: string;
  channel: ChannelId;
  templateId: string;
  error: unknown;
}

export interface OnRetryContext extends HookContextBase {
  to: string;
  channel: ChannelId;
  templateId: string;
  error: unknown;
  attempt: number;
}

export interface BeforeQueueContext extends HookContextBase {
  to: string;
  channel: ChannelId;
  templateId: string;
}

export interface AfterQueueContext extends HookContextBase {
  to: string;
  channel: ChannelId;
  templateId: string;
  jobId: string;
}

export interface OnPreferenceCheckContext extends HookContextBase {
  userId: string;
}

export interface OnTemplateRenderContext extends HookContextBase {
  to: string;
  channel: ChannelId;
  templateId: string;
}

export interface OnSuppressedContext extends HookContextBase {
  to: string;
  templateId: string;
}

export type HookContext =
  | BeforeSendContext
  | AfterSendContext
  | OnFailureContext
  | OnRetryContext
  | BeforeQueueContext
  | AfterQueueContext
  | OnPreferenceCheckContext
  | OnTemplateRenderContext
  | OnSuppressedContext;

export type Hook = (ctx: HookContext, value?: unknown) => Promise<void> | void;

export interface Plugin {
  id: string;
  /**
   * Hook contributions this plugin registers.
   */
  hooks?: Partial<Record<HookName, Hook>>;
  /**
   * Provider contributions this plugin registers.
   */
  providers?: Provider[];
  /**
   * Channel contributions this plugin registers.
   */
  channels?: Array<Channel<any>>;
}

export interface FudgeConfig {
  /**
   * Ordered list of plugin ids to load.
   */
  plugins: string[];
  templates: Record<string, TemplateDefinition>;
  /**
   * Default channels+providers used when `fudge.notify()` doesn't override them.
   */
  defaults?: {
    channels?: ChannelId[];
    providers?: Partial<Record<ChannelId, ProviderId>>;
  };
  /**
   * BullMQ + Redis configuration for queueing.
   */
  queue?: {
    redisUrl: string;
  };
  /**
   * Storage adapter config for Postgres in the MVP.
   */
  drizzle?: {
    postgresUrl: string;
  };
  /**
   * Provider-specific config. Providers validate and read the keys they own.
   */
  resend?: {
    apiKey: string;
    from: string;
  };
}

export class FudgeConfigError extends Error {
  issues: Array<{ path: string; message: string; code: string }>;
  constructor(message: string, issues: Array<{ path: string; message: string; code: string }>) {
    super(message);
    this.name = 'FudgeConfigError';
    this.issues = issues;
  }
}

export function formatZodPath(path: ZodIssue['path'] | undefined): string {
  if (!path || path.length === 0) return '<root>';
  return path.map(String).join('.');
}

