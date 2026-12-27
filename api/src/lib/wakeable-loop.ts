import type { Clock } from './clock';
import type { Logger } from './logger';

export interface WakeableLoop {
  /** Runs a pass now, then keeps going until stop. */
  start(): void;
  /** Asks for a pass soon: within activeMs, however many times it is called. */
  wake(): void;
  /** Schedules nothing more and waits for a pass in flight. */
  stop(): Promise<void>;
}

/** How soon a pass that failed is tried again, once: a dropped connection is gone by then. */
const RETRY_MS = 60_000;

/**
 * Repeats a piece of background work only as often as there is something to do, so an idle database
 * is left alone long enough to go to sleep. Between passes it waits for the time the next work falls
 * due, or for a wake. Passes never overlap.
 */
export function createWakeableLoop(opts: {
  /** One pass. Resolves to when the next work falls due, or null when nothing is waiting. */
  run: () => Promise<Date | null>;
  clock: Clock;
  logger: Logger;
  name: string;
  /** The soonest gap between passes. */
  activeMs: number;
  /** The longest gap between passes, and the one after a second failure in a row. */
  idleMs: number;
}): WakeableLoop {
  const { run, clock, logger, name, activeMs, idleMs } = opts;
  let started = false;
  let inFlight: Promise<void> | null = null;
  let timer: NodeJS.Timeout | undefined;
  /** When the timer goes off, in the same clock the due times use. */
  let firesAt = Infinity;
  let wokenDuringPass = false;
  let retried = false;

  function schedule(delayMs: number): void {
    clearTimeout(timer);
    firesAt = clock.now().getTime() + delayMs;
    timer = setTimeout(pass, delayMs);
    timer.unref();
  }

  async function next(): Promise<number> {
    try {
      const due = await run();
      retried = false;
      if (due === null) return idleMs;
      return Math.min(idleMs, Math.max(activeMs, due.getTime() - clock.now().getTime()));
    } catch (err) {
      logger.error({ err }, `${name} pass failed`);
      if (retried) return idleMs;
      retried = true;
      return Math.min(idleMs, RETRY_MS);
    }
  }

  function pass(): void {
    wokenDuringPass = false;
    inFlight = next().then((delayMs) => {
      inFlight = null;
      if (started) schedule(wokenDuringPass ? activeMs : delayMs);
    });
  }

  return {
    start() {
      if (started) return;
      started = true;
      // A pass still finishing from before a stop() schedules the next one itself.
      if (!inFlight) pass();
    },

    wake() {
      if (!started) return;
      // There is new work, so a failure is worth a quick retry again.
      retried = false;
      if (inFlight) wokenDuringPass = true;
      // Never later than already planned, or steady traffic would keep pushing the pass away.
      else if (clock.now().getTime() + activeMs < firesAt) schedule(activeMs);
    },

    async stop() {
      started = false;
      clearTimeout(timer);
      await inFlight;
    },
  };
}
