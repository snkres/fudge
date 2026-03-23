import type { ChannelId, ProviderId } from '../types/index.js';

export const FUDGE_QUEUE_NAME = 'fudge';

export const JOB_NAMES = {
  send: 'send',
} as const;

export type SendJobData = {
  notificationId: string;
  userId: string;
  /**
   * Channel recipient address (email for MVP).
   */
  to: string;
  channel: ChannelId;
  providerId: ProviderId;
  templateId: string;
  /**
   * Treated as the "type" key for preferences in v1.
   */
  type: string;
  variables: Record<string, unknown>;
  metadata?: Record<string, unknown>;
};

