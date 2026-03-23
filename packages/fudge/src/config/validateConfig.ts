import { z } from 'zod';

import type { ChannelId, FudgeConfig } from '../types/index.js';
import { FudgeConfigError, formatZodPath } from '../types/index.js';

const channelIdSchema = z.enum(['email', 'sms', 'push', 'socket', 'inApp']);

const templateSchema = z.object({
  id: z.string().min(1),
  subject: z.string().min(1).optional(),
  body: z.string().min(1),
  shortBody: z.string().min(1).optional(),
  overrides: z
    .record(
      channelIdSchema,
      z
        .object({
          subject: z.string().min(1).optional(),
          body: z.string().min(1).optional(),
          shortBody: z.string().min(1).optional(),
        })
        .strict()
        .partial(),
    )
    .optional(),
  variables: z.record(z.string(), z.any()).optional(),
});

const configSchema = z
  .object({
    plugins: z.array(z.string()).min(1),
    templates: z.record(z.string(), templateSchema),
    defaults: z
      .object({
        channels: z.array(channelIdSchema).optional(),
        providers: z.record(channelIdSchema, z.string()).optional(),
      })
      .strict()
      .optional(),
    queue: z
      .object({
        redisUrl: z.string().min(1),
      })
      .strict()
      .optional(),
    drizzle: z
      .object({
        postgresUrl: z.string().min(1),
      })
      .strict()
      .optional(),
    resend: z
      .object({
        apiKey: z.string().min(1),
        from: z.string().min(1),
      })
      .strict()
      .optional(),
  })
  .strict()
  .refine((cfg) => Object.keys(cfg.templates).length > 0, {
    message: '`templates` must not be empty',
    path: ['templates'],
  });

function ensureRequiredMvpConfig(parsed: unknown): FudgeConfig {
  // Note: The MVP uses Postgres + BullMQ + Resend.
  const cfg = parsed as FudgeConfig;

  const missing: Array<{ path: string; message: string; code: string }> = [];

  if (!cfg.queue?.redisUrl) missing.push({ path: 'queue.redisUrl', message: 'Missing `queue.redisUrl`', code: 'required' });
  if (!cfg.drizzle?.postgresUrl)
    missing.push({ path: 'drizzle.postgresUrl', message: 'Missing `drizzle.postgresUrl`', code: 'required' });
  if (!cfg.resend?.apiKey) missing.push({ path: 'resend.apiKey', message: 'Missing `resend.apiKey`', code: 'required' });
  if (!cfg.resend?.from) missing.push({ path: 'resend.from', message: 'Missing `resend.from`', code: 'required' });

  if (missing.length > 0) throw new FudgeConfigError('Invalid Fudge MVP config', missing);

  return cfg;
}

export function validateFudgeConfig(raw: unknown): FudgeConfig {
  const parsed = configSchema.safeParse(raw);
  if (!parsed.success) {
    throw new FudgeConfigError(
      'Invalid Fudge config',
      parsed.error.issues.map((issue) => ({
        path: formatZodPath(issue.path as (string | number)[] | undefined),
        message: issue.message,
        code: issue.code,
      })),
    );
  }

  return ensureRequiredMvpConfig(parsed.data);
}

