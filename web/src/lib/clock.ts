import { useEffect, useState } from 'react';

/** The current time; tests replace clock.now to pin it. */
export const clock = { now: (): Date => new Date() };

/** The current time, updated every `intervalMs` (a minute by default). */
export function useNow(intervalMs = 60_000): Date {
  const [now, setNow] = useState(() => clock.now());
  useEffect(() => {
    const timer = setInterval(() => {
      setNow(clock.now());
    }, intervalMs);
    return () => {
      clearInterval(timer);
    };
  }, [intervalMs]);
  return now;
}
