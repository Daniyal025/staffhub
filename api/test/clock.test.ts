import { FixedClock } from '../src/lib/clock';

describe('FixedClock', () => {
  it('advances deterministically', () => {
    const clock = new FixedClock('2026-12-02T09:00:00.000Z');
    clock.advance(30_000);
    expect(clock.now().toISOString()).toBe('2026-12-02T09:00:30.000Z');
  });

  it('returns a copy so callers cannot mutate the clock', () => {
    const clock = new FixedClock('2026-12-02T09:00:00.000Z');
    clock.now().setFullYear(2000);
    expect(clock.now().toISOString()).toBe('2026-12-02T09:00:00.000Z');
  });
});
