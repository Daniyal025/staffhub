/** A page whose content a later step of this plan builds. */
export function Placeholder({ title }: { title: string }) {
  return (
    <main className="p-gutter">
      <h1 className="text-2xl">{title}</h1>
    </main>
  );
}
