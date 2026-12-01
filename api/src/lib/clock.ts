/** Source of the current time. Inject it wherever "now" matters so tests stay deterministic. */
export interface Clock {
  now(): Date;
}

export const systemClock: Clock = {
  now: () => new Date(),
};

/** A clock that only moves when told to. For tests and scripted scenarios. */
export class FixedClock implements Clock {
  private current: number;

  constructor(iso: string) {
    this.current = new Date(iso).getTime();
  }

  now(): Date {
    return new Date(this.current);
  }

  advance(ms: number): void {
    this.current += ms;
  }
}
