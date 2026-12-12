import { useCallback, useSyncExternalStore } from 'react';

export type ReviewItem = 'departments' | 'leave' | 'helpdesk';

export interface ChecklistState {
  reviewed: ReviewItem[];
  dismissed: boolean;
}

const EMPTY: ChecklistState = { reviewed: [], dismissed: false };
const keyFor = (orgId: string) => `staffhub.getStarted.${orgId}`;
const listeners = new Set<() => void>();
const cache = new Map<string, { raw: string | null; state: ChecklistState }>();

function read(orgId: string): ChecklistState {
  let raw: string | null = null;
  try {
    raw = localStorage.getItem(keyFor(orgId));
  } catch {
    return EMPTY;
  }
  const cached = cache.get(orgId);
  if (cached?.raw === raw) return cached.state;
  let state = EMPTY;
  try {
    const parsed = raw ? (JSON.parse(raw) as Partial<ChecklistState>) : null;
    if (parsed) {
      state = {
        reviewed: Array.isArray(parsed.reviewed) ? parsed.reviewed : [],
        dismissed: parsed.dismissed === true,
      };
    }
  } catch {
    state = EMPTY;
  }
  cache.set(orgId, { raw, state });
  return state;
}

function write(orgId: string, state: ChecklistState) {
  try {
    localStorage.setItem(keyFor(orgId), JSON.stringify(state));
  } catch {
    // Without storage the checklist simply resets on the next visit.
  }
  listeners.forEach((listener) => {
    listener();
  });
}

/** This browser's progress through an organisation's getting-started checklist. */
export function checklistState(orgId: string): ChecklistState {
  return read(orgId);
}

export function markReviewed(orgId: string, item: ReviewItem): void {
  const state = read(orgId);
  if (!state.reviewed.includes(item))
    write(orgId, { ...state, reviewed: [...state.reviewed, item] });
}

export function setChecklistDismissed(orgId: string, dismissed: boolean): void {
  write(orgId, { ...read(orgId), dismissed });
}

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => listeners.delete(listener);
};

/** The checklist state, re-rendering when it changes anywhere in the app. */
export function useChecklist(orgId: string): ChecklistState {
  const snapshot = useCallback(() => read(orgId), [orgId]);
  return useSyncExternalStore(subscribe, snapshot);
}
