import { useId, type ReactNode } from 'react';

export interface ChartDatum {
  label: string;
  value: number;
}

/**
 * A chart with a title and, for screen readers, a table of the same numbers. children draws
 * the chart from the data; the chart itself is hidden from assistive technology.
 */
export function ChartFigure({
  title,
  data,
  valueLabel = 'Count',
  children,
}: {
  title: string;
  data: ChartDatum[];
  valueLabel?: string;
  children: (data: ChartDatum[]) => ReactNode;
}) {
  const id = useId();
  return (
    <figure
      aria-labelledby={id}
      className="flex flex-col gap-3 rounded-panel border border-line bg-surface p-panel"
    >
      <figcaption id={id} className="text-lg font-semibold">
        {title}
      </figcaption>
      <div aria-hidden="true" className="h-56 w-full">
        {children(data)}
      </div>
      <table className="sr-only">
        <caption>{title}</caption>
        <thead>
          <tr>
            <th scope="col">Label</th>
            <th scope="col">{valueLabel}</th>
          </tr>
        </thead>
        <tbody>
          {data.map((datum) => (
            <tr key={datum.label}>
              <th scope="row">{datum.label}</th>
              <td>{datum.value}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </figure>
  );
}
