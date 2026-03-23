import IORedis from 'ioredis';
import { Worker } from 'bullmq';
import type { Job } from 'bullmq';

import type { SendJobData } from './jobs.js';
import { FUDGE_QUEUE_NAME, JOB_NAMES } from './jobs.js';

export interface CreateFudgeWorkerOptions {
  redisUrl: string;
  queueName?: string;
  concurrency?: number;
  /**
   * Used when the worker is launched from a different working directory
   * than the user's `fudge.config.*`.
   */
  cwd?: string;
  processor: (data: SendJobData, job: Job) => Promise<void>;
}

function assertNodeRuntime(): void {
  if (typeof process === 'undefined' || typeof (process as any).versions?.node !== 'string') {
    throw new Error('BullMQ worker is supported only in Node runtimes.');
  }
}

export function createFudgeWorker(opts: CreateFudgeWorkerOptions) {
  assertNodeRuntime();

  const connection = new IORedis(opts.redisUrl, { maxRetriesPerRequest: null });
  const queueName = opts.queueName ?? FUDGE_QUEUE_NAME;

  const worker = new Worker(
    queueName,
    async (job) => {
      if (!job) return;
      if (job.name !== JOB_NAMES.send) return;

      const data = job.data as SendJobData;
      await opts.processor(data, job);
    },
    {
      // BullMQ uses its own ioredis types; casting keeps declaration generation stable.
      connection: connection as any,
      concurrency: opts.concurrency ?? 5,
    },
  );

  return worker;
}

