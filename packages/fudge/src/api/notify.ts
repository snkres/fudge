import crypto from 'node:crypto';
import { drizzle } from 'drizzle-orm/node-postgres';
import { Pool } from 'pg';

import type { ChannelId, FudgeConfig, HookContext, NotificationPayload, NotificationPreference, ProviderId, TemplateDefinition, NotificationRecord, HookName, NotificationStatus } from '../types/index.js';
import type { StorageAdapter } from '../storage/StorageAdapter.js';
import { loadFudgeConfig } from '../config/loadConfig.js';
import { resolvePluginRegistry } from '../plugins/registry.js';
import { executeHooks } from '../hooks/executeHooks.js';
import { drizzleAdapter } from '../storage/drizzleAdapter.js';
import type { SendJobData } from '../queue/jobs.js';
import { FudgeQueue } from '../queue/bullQueue.js';
import { createFudgeWorker } from '../queue/worker.js';

import type { Job } from 'bullmq';

function interpolate(template: string, variables: Record<string, unknown>): string {
  return template.replace(/\{\{\s*([a-zA-Z0-9_]+)\s*\}\}/g, (_match, key: string) => {
    const value = variables[key];
    if (value === undefined || value === null) return '';
    return String(value);
  });
}

function renderTemplateForChannel(args: {
  template: TemplateDefinition;
  channel: ChannelId;
  variables: Record<string, unknown>;
}): { subject?: string; body: string; shortBody?: string } {
  const override = args.template.overrides?.[args.channel];

  const subject = override?.subject ?? args.template.subject;
  const body = override?.body ?? args.template.body;
  const shortBody = override?.shortBody ?? args.template.shortBody;

  return {
    subject: subject ? interpolate(subject, args.variables) : undefined,
    body: interpolate(body, args.variables),
    shortBody: shortBody ? interpolate(shortBody, args.variables) : undefined,
  };
}

async function createStorageAdapter(config: FudgeConfig): Promise<StorageAdapter> {
  const pool = new Pool({ connectionString: config.drizzle?.postgresUrl });
  const db = drizzle(pool);
  return drizzleAdapter(db);
}

function chooseProviderId(args: {
  channel: ChannelId;
  providerOverrides?: Partial<Record<ChannelId, ProviderId>>;
  config: FudgeConfig;
  pluginProviders: Array<{ providerId: ProviderId; providerChannel: ChannelId }>;
}): ProviderId {
  const override = args.providerOverrides?.[args.channel];
  if (override) return override;

  const defaultProvider = args.config.defaults?.providers?.[args.channel];
  if (defaultProvider) return defaultProvider;

  const first = args.pluginProviders.find((p) => p.providerChannel === args.channel);
  if (!first) {
    throw new Error(`No provider found for channel '${args.channel}'`);
  }

  return first.providerId;
}

function shouldSuppress(args: { preference: NotificationPreference; channel: ChannelId; type: string }): boolean {
  if (args.preference.globalOptOut) return true;
  if (args.preference.channelOptOut?.[args.channel]) return true;
  if (args.preference.typeOptOut?.[args.type]) return true;
  return false;
}

export interface FudgeResultChannel {
  channel: ChannelId;
  status: NotificationStatus;
}

export interface FudgeResult {
  notificationId: string;
  status: 'queued' | 'suppressed';
  channels: FudgeResultChannel[];
  queuedJobIds?: string[];
  suppressedChannels?: ChannelId[];
}

export async function notify(
  payload: NotificationPayload<Record<string, unknown>>,
  opts: { cwd?: string } = {},
): Promise<FudgeResult> {
  const cwd = opts.cwd ?? process.cwd();
  const config = await loadFudgeConfig(cwd);
  const registry = resolvePluginRegistry(config.plugins);

  const storage = await createStorageAdapter(config);
  const queue = new FudgeQueue({ redisUrl: config.queue?.redisUrl as string });

  const requestedChannels: ChannelId[] = payload.channels ?? config.defaults?.channels ?? ['email'];
  const providerOverrides = payload.providers;

  const recipients = Array.isArray(payload.to) ? payload.to : [payload.to];

  const template = config.templates[payload.template.id];
  if (!template) throw new Error(`Unknown template id '${payload.template.id}'`);

  const pluginProviders = Object.values(registry.providers).map((p) => ({
    providerId: p!.id,
    providerChannel: p!.channel,
  }));

  const queuedJobIds: string[] = [];
  const channelStatusesByChannel: Partial<Record<ChannelId, NotificationStatus>> = {};
  const suppressedChannels: ChannelId[] = [];
  let firstNotificationId: string | null = null;

  // v1 MVP simplifying assumption: `to` is both userId and channel address (email for now).
  for (const userId of recipients) {
    const preference = await storage.getPreferences(userId);

    const perRecipientNotificationIds: string[] = [];
    const perRecipientQueuedChannelIds: ChannelId[] = [];
    const perRecipientSuppressedChannelIds: ChannelId[] = [];

    for (const channel of requestedChannels) {
      const notificationId = crypto.randomUUID();
      perRecipientNotificationIds.push(notificationId);
      firstNotificationId ??= notificationId;

      const ctxPreference = { notificationId, userId } as const;
      await executeHooks(registry.hooks.onPreferenceCheck, ctxPreference, undefined, { mode: 'series' });

      const type = payload.template.id;
      const suppressed = shouldSuppress({ preference, channel, type });

      if (suppressed) {
        await storage.createNotification({
          id: notificationId,
          userId,
          channel,
          type,
          templateId: payload.template.id,
          status: 'suppressed',
        });

        perRecipientSuppressedChannelIds.push(channel);
        channelStatusesByChannel[channel] = 'suppressed';
        continue;
      }

      const providerId = chooseProviderId({
        channel,
        providerOverrides,
        config,
        pluginProviders,
      });

      await storage.createNotification({
        id: notificationId,
        userId,
        channel,
        type,
        templateId: payload.template.id,
        status: 'queued',
        providerId,
      });
      channelStatusesByChannel[channel] = 'queued';

      const ctxBeforeQueue = { notificationId, to: userId, channel, templateId: payload.template.id } as const;
      await executeHooks(registry.hooks.beforeQueue, ctxBeforeQueue);

      const data: SendJobData = {
        notificationId,
        userId,
        to: userId,
        channel,
        providerId,
        templateId: payload.template.id,
        type,
        variables: payload.template.variables,
      };

      const { scheduleAt, priority } = payload.options ?? {};
      const { jobId } = await queue.addSendJob(data, { scheduleAt, priority });
      queuedJobIds.push(jobId);
      perRecipientQueuedChannelIds.push(channel);

      const ctxAfterQueue = {
        notificationId,
        to: userId,
        channel,
        templateId: payload.template.id,
        jobId,
      } as const;
      await executeHooks(registry.hooks.afterQueue, ctxAfterQueue);
    }

    const allSuppressed = perRecipientQueuedChannelIds.length === 0 && perRecipientNotificationIds.length > 0;
    if (allSuppressed) {
      const firstSuppressedNotificationId = perRecipientNotificationIds[0]!;
      const ctxSuppressed = { notificationId: firstSuppressedNotificationId, to: userId, templateId: payload.template.id } as const;
      await executeHooks(registry.hooks.onSuppressed, ctxSuppressed);
    }
  }

  const resultChannels: FudgeResultChannel[] = requestedChannels.map((channel) => ({
    channel,
    status: channelStatusesByChannel[channel] ?? 'suppressed',
  }));

  const overallStatus: FudgeResult['status'] = resultChannels.some((c) => c.status === 'queued') ? 'queued' : 'suppressed';
  const suppressedChannelsFinal = resultChannels.filter((c) => c.status === 'suppressed').map((c) => c.channel);

  return {
    notificationId: firstNotificationId ?? crypto.randomUUID(),
    status: overallStatus,
    channels: resultChannels,
    queuedJobIds: overallStatus === 'queued' ? queuedJobIds : undefined,
    suppressedChannels: suppressedChannelsFinal.length > 0 ? suppressedChannelsFinal : undefined,
  };
}

export async function createSendJobProcessor(args: { cwd?: string } = {}) {
  const cwd = args.cwd ?? process.cwd();
  const config = await loadFudgeConfig(cwd);
  const registry = resolvePluginRegistry(config.plugins);

  const storage = await createStorageAdapter(config);

  return async (data: SendJobData, job: Job) => {
    const ctxBase = { notificationId: data.notificationId, to: data.to, channel: data.channel, templateId: data.templateId } as const;

    const channel = registry.channels[data.channel];
    if (!channel) throw new Error(`No registered channel '${data.channel}'`);

    const provider = registry.providers[data.providerId];
    if (!provider) throw new Error(`No registered provider '${data.providerId}'`);

    const template = config.templates[data.templateId];
    if (!template) throw new Error(`No registered template '${data.templateId}'`);

    const rendered = renderTemplateForChannel({
      template,
      channel: data.channel,
      variables: data.variables,
    });

    await executeHooks(registry.hooks.onTemplateRender, { notificationId: data.notificationId, to: data.to, channel: data.channel, templateId: data.templateId }, undefined);
    await executeHooks(registry.hooks.beforeSend, ctxBase);

    try {
      const providerConfig = provider.configKey ? (config as any)[provider.configKey] : config;

      const providerPayload = {
        to: data.to,
        channel: data.channel,
        templateId: data.templateId,
        subject: rendered.subject,
        body: rendered.body,
        shortBody: rendered.shortBody,
        variables: data.variables,
        metadata: data.metadata,
      };

      const sendResult = await channel.send(providerPayload, provider, providerConfig);

      await executeHooks(registry.hooks.afterSend, { notificationId: data.notificationId, to: data.to, channel: data.channel, templateId: data.templateId, providerMessageId: (sendResult as any)?.providerMessageId }, undefined);

      await storage.createNotification({
        id: data.notificationId,
        userId: data.userId,
        channel: data.channel,
        type: data.type,
        templateId: data.templateId,
        status: 'sent',
        providerId: data.providerId,
        providerMessageId: (sendResult as any)?.providerMessageId,
      });
    } catch (error) {
      if (job.attemptsMade > 1) {
        await executeHooks(
          registry.hooks.onRetry,
          {
            notificationId: data.notificationId,
            to: data.to,
            channel: data.channel,
            templateId: data.templateId,
            error,
            attempt: job.attemptsMade,
          },
          undefined,
        );
      }

      await executeHooks(
        registry.hooks.onFailure,
        {
          notificationId: data.notificationId,
          to: data.to,
          channel: data.channel,
          templateId: data.templateId,
          error,
        },
        undefined,
      );

      await storage.createNotification({
        id: data.notificationId,
        userId: data.userId,
        channel: data.channel,
        type: data.type,
        templateId: data.templateId,
        status: 'failed',
        providerId: data.providerId,
        metadata: { error: error instanceof Error ? error.message : String(error) },
      });

      // Re-throw so BullMQ can retry.
      throw error;
    }
  };
}

export async function startMvpWorker(args: { cwd?: string; concurrency?: number } = {}) {
  const cwd = args.cwd ?? process.cwd();
  const config = await loadFudgeConfig(cwd);

  if (!config.queue?.redisUrl) {
    throw new Error('Missing `queue.redisUrl` in fudge.config.*');
  }

  const processor = await createSendJobProcessor({ cwd });

  const worker = createFudgeWorker({
    redisUrl: config.queue.redisUrl,
    concurrency: args.concurrency ?? 5,
    cwd,
    processor,
  });

  return worker;
}

