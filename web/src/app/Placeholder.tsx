/** A page whose content a later step of this plan builds. */
export function Placeholder({ title }: { title: string }) {
  return <h1 className="text-3xl">{title}</h1>;
}
