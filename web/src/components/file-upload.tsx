import { Upload } from 'lucide-react';
import { useId, useState } from 'react';
import { cn } from '@/lib/cn';

/** One file, chosen with the picker or dropped on the box. */
export function FileUpload({
  accept,
  onFile,
  disabled = false,
  label = 'Attach a file',
  hint,
}: {
  accept?: string;
  onFile: (file: File) => void;
  disabled?: boolean;
  label?: string;
  hint?: string;
}) {
  const id = useId();
  const [over, setOver] = useState(false);
  const take = (files: FileList | null) => {
    const file = files?.[0];
    if (file && !disabled) onFile(file);
  };

  return (
    <div
      className={cn(
        'flex flex-col items-center gap-2 rounded-panel border-2 border-dashed border-line p-4 text-center',
        over && 'border-primary bg-primary-soft',
        disabled && 'opacity-60',
      )}
      onDragOver={(event) => {
        event.preventDefault();
        setOver(true);
      }}
      onDragLeave={() => {
        setOver(false);
      }}
      onDrop={(event) => {
        event.preventDefault();
        setOver(false);
        take(event.dataTransfer.files);
      }}
    >
      <Upload aria-hidden="true" className="size-5 text-ink-muted" />
      <label htmlFor={id} className="cursor-pointer font-semibold text-primary underline">
        {label}
      </label>
      <input
        id={id}
        type="file"
        accept={accept}
        disabled={disabled}
        className="sr-only"
        aria-describedby={hint ? `${id}-hint` : undefined}
        onChange={(event) => {
          take(event.target.files);
          event.target.value = '';
        }}
      />
      <p className="text-sm text-ink-muted">or drop it here</p>
      {hint ? (
        <p id={`${id}-hint`} className="text-xs text-ink-muted">
          {hint}
        </p>
      ) : null}
    </div>
  );
}

/** 2048 → "2 KB", 1572864 → "1.5 MB". */
export function fileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  const mb = bytes / (1024 * 1024);
  return `${mb >= 10 ? Math.round(mb) : Math.round(mb * 10) / 10} MB`;
}
