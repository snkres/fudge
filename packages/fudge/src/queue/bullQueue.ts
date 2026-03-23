import IORedis from 'ioredis';
import { Queue } from 'bullmq';

import type { SendJobData } from './jobs.js';
import { FUDGE_QUEUE_NAME, JOB_NAMES } from './jobs.js';

export interface CreateFudgeQueueOptions {
  redisUrl: string;
  queueName?: string;
}

export class FudgeQueue {
  private readonly queue: Queue;

  constructor(private readonly opts: CreateFudgeQueueOptions) {
    const connection = new IORedis(opts.redisUrl, { maxRetriesPerRequest: null });
    const queueName = opts.queueName ?? FUDGE_QUEUE_NAME;

    this.queue = new Queue(queueName, {
      // BullMQ uses its own ioredis types; casting keeps declaration generation stable.
      connection: connection as any,
    });
  }

  async addSendJob(
    data: SendJobData,
    options: {
      scheduleAt?: number; // epoch ms
      priority?: number;
    } = {},
  ): Promise<{ jobId: string }> {
    const attempts = 5;
    const initialBackoffDelayMs = 1000;

    const delay =
      typeof options.scheduleAt === 'number'
        ? Math.max(0, options.scheduleAt - Date.now())
        : 0;

    const job = await this.queue.add(
      JOB_NAMES.send,
      data,
      {
        jobId: data.notificationId,
        priority: options.priority,
        delay,
        attempts,
        backoff: {
          type: 'exponential',
          delay: initialBackoffDelayMs,
        },
      },
    );

    return { jobId: job.id as string };
  }
}

