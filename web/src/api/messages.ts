import { isApiError } from './errors';
import { productName } from '@/lib/product';

export const GENERIC_MESSAGE = 'Something went wrong. Try again.';

const MESSAGES: Record<string, string> = {
  NETWORK: `Can't reach ${productName}. Check your connection and try again.`,
  INVALID_CREDENTIALS: "That email and password don't match an account in this workspace.",
  ACCOUNT_DISABLED: 'This account has been deactivated. Ask an admin in your workspace.',
  WORKSPACE_NOT_FOUND: "There's no workspace with that name.",
  WORKSPACE_SUSPENDED: 'This workspace has been suspended.',
  WORKSPACE_PENDING_DELETION:
    'This workspace is scheduled for deletion. Only the owner can sign in, to cancel it.',
  WORKSPACE_EXPIRED: 'This demo has closed.',
  WORKSPACE_TAKEN: 'That name is taken. Try another.',
  WORKSPACE_RESERVED: 'That name is reserved. Try another.',
  RATE_LIMITED: 'Too many attempts. Wait a minute and try again.',
  BOT_CHECK_FAILED: "The bot check didn't pass. Complete it again.",
  SANDBOX_CAPACITY: 'Too many demos are running right now. Try again in a few minutes.',
  PASSWORD_INCORRECT: "That password isn't right.",
  PASSWORD_TOKEN_INVALID: 'This link has expired or was already used.',
  VERIFICATION_TOKEN_INVALID: 'This link has expired or was already used.',
  LEAVE_OVERLAP: 'You already have leave booked on some of these days.',
  LEAVE_INSUFFICIENT_BALANCE: "You don't have enough days left of this leave type.",
  TICKET_CLOSED: 'This ticket is closed. Raise a new one if you still need help.',
  UNSUPPORTED_FILE_TYPE: 'Upload a PDF, Word, Excel, PowerPoint, PNG, JPEG or WebP file.',
  OWNER_MUST_TRANSFER: 'Transfer ownership to another admin before deleting your account.',
};

/** What to tell the person about an error: the mapped message, else the API's detail. */
export function messageFor(error: unknown): string {
  if (!isApiError(error)) return GENERIC_MESSAGE;
  return MESSAGES[error.code] ?? error.detail ?? GENERIC_MESSAGE;
}
