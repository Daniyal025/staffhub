import { useState } from 'react';
import { FormError } from '@/components/form-error';
import { Button } from '@/components/ui/button';
import { Dialog, DialogClose, DialogContent, DialogTrigger } from '@/components/ui/dialog';
import { Field } from '@/components/ui/label';
import { PasswordInput } from '@/components/ui/password-input';
import { useDeleteAccount } from './api';

export function DeleteAccountDialog() {
  const [open, setOpen] = useState(false);
  const [password, setPassword] = useState('');
  const [missing, setMissing] = useState(false);
  const remove = useDeleteAccount();

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (!next) {
          setPassword('');
          setMissing(false);
          remove.reset();
        }
      }}
    >
      <DialogTrigger asChild>
        <Button variant="danger" className="self-start">
          Delete my account
        </Button>
      </DialogTrigger>
      <DialogContent
        title="Delete your account?"
        description="Your name, contact details and photo are removed and you can't sign in again. Your organisation keeps its records, such as tickets and leave, under “Deleted user”. This can't be undone."
      >
        <form
          noValidate
          className="flex flex-col gap-4"
          onSubmit={(event) => {
            event.preventDefault();
            if (remove.isPending) return;
            if (!password) {
              setMissing(true);
              return;
            }
            // Signing out leaves this page; the sign-in page then says the account is gone.
            remove.mutate(password);
          }}
        >
          <FormError error={remove.error} />
          <Field
            id="delete-password"
            label="Password"
            error={missing ? 'Enter your password.' : undefined}
          >
            <PasswordInput
              id="delete-password"
              autoComplete="current-password"
              value={password}
              aria-invalid={missing || undefined}
              aria-describedby={missing ? 'delete-password-error' : undefined}
              onChange={(event) => {
                setPassword(event.target.value);
                if (event.target.value) setMissing(false);
              }}
            />
          </Field>
          <div className="flex justify-end gap-2">
            <DialogClose asChild>
              <Button variant="ghost">Keep my account</Button>
            </DialogClose>
            <Button type="submit" variant="danger" disabled={remove.isPending}>
              Delete my account
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
