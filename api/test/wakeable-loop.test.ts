import type { Clock } from '../src/lib/clock';
import type { Logger } from '../src/lib/logger';
import { createWakeableLoop, type WakeableLoop } from '../src/lib/wakeable-loop';

const SECOND = 1000;
const MINUTE = 60 * SECOND;
const HOUR = 60 * MINUTE;
const clock: Clock = { now: () => new Date() };
const inMs = (ms: number) => new Date(Date.now() + ms);

let loop: WakeableLoop | undefined;
let errors: jest.Mock;

function loopOf(run: () => Promise<Date | null>): WakeableLoop {
  errors = jest.fn();
  loop = createWakeableLoop({
    run,
    clock,
    logger: { error: errors } as unknown as Logger,
    name: 'test',
    activeMs: 5 * SECOND,
    idleMs: HOUR,
  });
  return loop;
}

beforeEach(() => {
  jest.useFakeTimers({ now: new Date('2026-12-02T09:00:00Z') });
});
afterEach(async () => {
  await loop?.stop();
  jest.useRealTimers();
});

describe('wakeable loop', () => {
  it('runs once at start, then waits idleMs when nothing is due', async () => {
    const run = jest.fn(() => Promise.resolve(null));
    loopOf(run).start();
    await jest.advanceTimersByTimeAsync(0);
    expect(run).toHaveBeenCalledTimes(1);
    await jest.advanceTimersByTimeAsync(HOUR - 1);
    expect(run).toHaveBeenCalledTimes(1);
    await jest.advanceTimersByTimeAsync(1);
    expect(run).toHaveBeenCalledTimes(2);
  });

  it.each([
    ['the due time', 20 * MINUTE, 20 * MINUTE],
    ['activeMs when the due time has passed', -MINUTE, 5 * SECOND],
    ['idleMs when the due time is far off', 30 * HOUR, HOUR],
  ])('sleeps until %s', async (_name, due, wait) => {
    const run = jest.fn(() => Promise.resolve<Date | null>(inMs(due)));
    loopOf(run).start();
    await jest.advanceTimersByTimeAsync(wait - 1);
    expect(run).toHaveBeenCalledTimes(1);
    await jest.advanceTimersByTimeAsync(1);
    expect(run).toHaveBeenCalledTimes(2);
  });

  it('wake runs a pass within activeMs, and many wakes make one pass', async () => {
    const run = jest.fn(() => Promise.resolve(null));
    loopOf(run).start();
    await jest.advanceTimersByTimeAsync(MINUTE);
    // Wakes keep coming: each one must not push the pass further away.
    for (let i = 0; i < 5; i += 1) {
      loop?.wake();
      await jest.advanceTimersByTimeAsync(SECOND);
    }
    expect(run).toHaveBeenCalledTimes(2);
    await jest.advanceTimersByTimeAsync(HOUR - SECOND);
    expect(run).toHaveBeenCalledTimes(2);
  });

  it('a wake never delays a pass that is due sooner', async () => {
    const run = jest.fn(() => Promise.resolve<Date | null>(inMs(6 * SECOND)));
    loopOf(run).start();
    await jest.advanceTimersByTimeAsync(4 * SECOND);
    loop?.wake();
    await jest.advanceTimersByTimeAsync(2 * SECOND);
    expect(run).toHaveBeenCalledTimes(2);
  });

  it('a wake during a pass causes exactly one more pass', async () => {
    let finish: () => void = () => undefined;
    const run = jest
      .fn<Promise<null>, []>()
      .mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            finish = () => {
              resolve(null);
            };
          }),
      )
      .mockResolvedValue(null);
    loopOf(run).start();
    await jest.advanceTimersByTimeAsync(MINUTE);
    loop?.wake();
    loop?.wake();
    finish();
    await jest.advanceTimersByTimeAsync(5 * SECOND);
    expect(run).toHaveBeenCalledTimes(2);
    await jest.advanceTimersByTimeAsync(30 * MINUTE);
    expect(run).toHaveBeenCalledTimes(2);
  });

  it('passes never overlap, and stop waits for the one in flight', async () => {
    let open = 0;
    let most = 0;
    const run = jest.fn(async () => {
      open += 1;
      most = Math.max(most, open);
      await new Promise((resolve) => setTimeout(resolve, 30 * SECOND));
      open -= 1;
      return null;
    });
    loopOf(run).start();
    loop?.start();
    for (let i = 0; i < 10; i += 1) {
      loop?.wake();
      await jest.advanceTimersByTimeAsync(10 * SECOND);
    }
    expect(most).toBe(1);

    loop?.wake();
    await jest.advanceTimersByTimeAsync(5 * SECOND);
    expect(open).toBe(1);
    let stopped = false;
    const stopping = loop?.stop().then(() => {
      stopped = true;
    });
    await jest.advanceTimersByTimeAsync(SECOND);
    expect(stopped).toBe(false);
    await jest.advanceTimersByTimeAsync(30 * SECOND);
    await stopping;
    expect(open).toBe(0);

    const passes = run.mock.calls.length;
    loop?.wake();
    await jest.advanceTimersByTimeAsync(3 * HOUR);
    expect(run).toHaveBeenCalledTimes(passes);
  });

  it('a pass that throws is logged and tried again a minute later, then after idleMs', async () => {
    const run = jest.fn(() => Promise.reject(new Error('the database is away')));
    loopOf(run).start();
    await jest.advanceTimersByTimeAsync(MINUTE - 1);
    expect(run).toHaveBeenCalledTimes(1);
    expect(errors).toHaveBeenCalledTimes(1);
    await jest.advanceTimersByTimeAsync(1);
    expect(run).toHaveBeenCalledTimes(2);
    // A database that stays away is not asked every minute.
    await jest.advanceTimersByTimeAsync(HOUR - 1);
    expect(run).toHaveBeenCalledTimes(2);
    await jest.advanceTimersByTimeAsync(1);
    expect(run).toHaveBeenCalledTimes(3);
  });

  it('after a failure, a wake or a good pass earns another quick retry', async () => {
    const away = () => Promise.reject(new Error('the database is away'));
    const run = jest.fn(() => Promise.resolve<Date | null>(null));
    run.mockImplementationOnce(away).mockImplementationOnce(away).mockImplementationOnce(away);
    loopOf(run).start();
    await jest.advanceTimersByTimeAsync(MINUTE);
    expect(run).toHaveBeenCalledTimes(2);
    loop?.wake();
    await jest.advanceTimersByTimeAsync(5 * SECOND);
    expect(run).toHaveBeenCalledTimes(3);
    await jest.advanceTimersByTimeAsync(MINUTE);
    expect(run).toHaveBeenCalledTimes(4);

    run.mockImplementationOnce(away);
    await jest.advanceTimersByTimeAsync(HOUR);
    expect(run).toHaveBeenCalledTimes(5);
    await jest.advanceTimersByTimeAsync(MINUTE);
    expect(run).toHaveBeenCalledTimes(6);
  });

  it('a wake before start does nothing', async () => {
    const run = jest.fn(() => Promise.resolve(null));
    loopOf(run).wake();
    await jest.advanceTimersByTimeAsync(2 * HOUR);
    expect(run).not.toHaveBeenCalled();
  });
});
