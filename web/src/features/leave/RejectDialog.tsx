import { useState } from 'react';
import { FormError } from '@/components/form-error';
import { Button } from '@/components/ui/button';
import { Dialog, DialogClose, DialogContent, DialogTrigger } from '@/components/ui/dialog';
import { Field } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { useDecideLeave } from './api';

export const NOTE_REQUIRED = 'Say why, so they know what to change.';

/** Reject from a list: the note the requester will read is asked for in a dialog. */
export function RejectDialog({ requestId, who }: { requestId: string; who: string }) {
  const [open, setOpen] = useState(false);
  const [note, setNote] = useState('');
  const [missing, setMissing] = useState(false);
  const decide = useDecideLeave();
  const id = `reject-note-${requestId}`;

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (!next) {
          setNote('');
          setMissing(false);
          decide.reset();
        }
      }}
    >
      <DialogTrigger asChild>
        <Button variant="secondary" size="sm">
          Reject
        </Button>
      </DialogTrigger>
      <DialogContent
        title="Reject this request?"
        description={`${who} will see your note, so say what would work instead.`}
      >
        <form
          noValidate
          className="flex flex-col gap-4"
          onSubmit={(event) => {
            event.preventDefault();
            if (!note.trim()) {
              setMissing(true);
              return;
            }
            decide.mutate(
              { id: requestId, action: 'reject', note },
              {
                onSuccess: () => {
                  setOpen(false);
                },
              },
            );
          }}
        >
          <FormError error={decide.error} />
          <Field id={id} label="Note" error={missing ? NOTE_REQUIRED : undefined}>
            <Textarea
              id={id}
              rows={3}
              maxLength={500}
              value={note}
              aria-invalid={missing || undefined}
              aria-describedby={missing ? `${id}-error` : undefined}
              onChange={(event) => {
                setNote(event.target.value);
                if (event.target.value.trim()) setMissing(false);
              }}
            />
          </Field>
          <div className="flex justify-end gap-2">
            <DialogClose asChild>
              <Button variant="ghost">Keep it pending</Button>
            </DialogClose>
            <Button type="submit" variant="danger" disabled={decide.isPending}>
              Reject
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
