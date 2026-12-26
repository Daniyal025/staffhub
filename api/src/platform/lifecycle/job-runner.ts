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
  /** Called after a pass that changed something, which may have queued mail. */
  onChanged?: () => void;
  /** Names the runner in its log lines. Defaults to 'clean-up'. */
  name?: string;
}): JobRunner {
  const { clock, logger, jobs, intervalMs } = deps;
  const name = deps.name ?? 'clean-up';
  let running: Promise<Record<string, number>> | null = null;
  let timer: NodeJS.Timeout | null = null;

  async function pass(): Promise<Record<string, number>> {
    const now = clock.now();
    const report: Record<string, number> = {};
    for (const job of jobs) {
      try {
        report[job.name] = await job.run(now);
      } catch (err) {
        logger.error({ err, job: job.name }, `${name} job failed`);
        report[job.name] = -1;
      }
    }
    // A pass that changed nothing is routine; log it at debug so idle timers stay quiet.
    const changed = Object.values(report).some((n) => n !== 0);
    if (changed) logger.info({ report }, `${name} pass finished`);
    else logger.debug({ report }, `${name} pass finished`);
    if (Object.values(report).some((n) => n > 0)) deps.onChanged?.();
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
