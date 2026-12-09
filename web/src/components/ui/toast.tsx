import { Toast as ToastPrimitive } from 'radix-ui';
import { useSyncExternalStore } from 'react';
import { cn } from '@/lib/cn';

export interface ToastMessage {
  id: number;
  text: string;
  tone: 'success' | 'danger';
}

let toasts: ToastMessage[] = [];
let nextId = 1;
const listeners = new Set<() => void>();
const emit = () => {
  listeners.forEach((listener) => {
    listener();
  });
};

/** Shows a short confirmation such as "Leave requested." in the corner of the screen. */
export function toast(text: string, tone: ToastMessage['tone'] = 'success'): void {
  toasts = [...toasts, { id: nextId++, text, tone }];
  emit();
}

function dismiss(id: number) {
  toasts = toasts.filter((t) => t.id !== id);
  emit();
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function Toaster() {
  const items = useSyncExternalStore(subscribe, () => toasts);
  return (
    <ToastPrimitive.Provider duration={5000}>
      {items.map((t) => (
        <ToastPrimitive.Root
          key={t.id}
          onOpenChange={(open) => {
            if (!open) dismiss(t.id);
          }}
          className={cn(
            'rounded-overlay border bg-surface px-4 py-3 font-semibold shadow-overlay',
            t.tone === 'success' ? 'border-success/40 text-ink' : 'border-danger/40 text-danger',
          )}
        >
          <ToastPrimitive.Description>{t.text}</ToastPrimitive.Description>
        </ToastPrimitive.Root>
      ))}
      <ToastPrimitive.Viewport className="fixed right-4 bottom-4 z-50 flex w-80 max-w-[calc(100vw-2rem)] flex-col gap-2" />
    </ToastPrimitive.Provider>
  );
}
