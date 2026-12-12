/** Shown while the session is restored, before anything else can render. */
export function FullPageLoading() {
  return (
    <div role="status" className="flex min-h-dvh items-center justify-center bg-canvas">
      <span className="sr-only">Loading</span>
      <span aria-hidden="true" className="size-8 animate-pulse rounded-full bg-primary-soft" />
    </div>
  );
}
