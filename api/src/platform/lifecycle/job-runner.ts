import type { Clock } from '../../lib/clock';
import type { Logger } from '../../lib/logger';

/** One clean-up step. run returns how many things it removed or changed. */
export interface LifecycleJob {
  name: string;
  run(now: Date): Promise<number>;
}

export interface JobRunner {
  /** Runs a pass now and then every interval. */
  start(): void;
  /** Stops the timer and waits for a running pass to finish. */
  stop(): Promise<void>;
  /** One pass over every job, in order: job name to count, or -1 for a job that failed. */
  runOnce(): Promise<Record<string, number>>;
}

/**
 * Runs the clean-up jobs in process (spec §13 allows it). Passes in one process never overlap: a call
 * during a pass gets that pass. Each job is idempotent and claims rows with SKIP LOCKED, so passes
 * on two instances may overlap safely.
 */
export function createJobRunner(deps: {
  clock: Clock;
  logger: Logger;
  jobs: LifecycleJob[];
  intervalMs: number;
}): JobRunner {
  const { clock, logger, jobs, intervalMs } = deps;
  let running: Promise<Record<string, number>> | null = null;
  let timer: NodeJS.Timeout | null = null;

  async function pass(): Promise<Record<string, number>> {
    const now = clock.now();
    const report: Record<string, number> = {};
    for (const job of jobs) {
      try {
        report[job.name] = await job.run(now);
      } catch (err) {
        logger.error({ err, job: job.name }, 'Clean-up job failed');
        report[job.name] = -1;
      }
    }
    logger.info({ report }, 'Clean-up pass finished');
    return report;
  }

  function runOnce(): Promise<Record<string, number>> {
    running ??= pass().finally(() => {
      running = null;
    });
    return running;
  }

  return {
    runOnce,
    start() {
      if (timer) return;
      void runOnce();
      timer = setInterval(() => void runOnce(), intervalMs);
      timer.unref();
    },
    async stop() {
      if (timer) clearInterval(timer);
      timer = null;
      if (running) await running;
    },
  };
}
