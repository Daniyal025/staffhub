import 'package:staffhub_mobile/core/config/product.dart';
import 'package:staffhub_mobile/core/result/failure.dart';
import 'package:staffhub_mobile/l10n/gen/app_localizations.dart';

/// The words a person sees for [failure].
String failureMessage(Failure failure, AppLocalizations l10n) =>
    switch (failure) {
      NetworkFailure() => l10n.errorNetwork(productName),
      UnexpectedFailure() => l10n.errorGeneric,
      ApiFailure(:final code) => switch (code) {
        'INVALID_CREDENTIALS' => l10n.errorInvalidCredentials,
        'ACCOUNT_DISABLED' => l10n.errorAccountDisabled,
        'WORKSPACE_NOT_FOUND' => l10n.errorWorkspaceNotFound,
        'WORKSPACE_SUSPENDED' => l10n.errorWorkspaceSuspended,
        'WORKSPACE_EXPIRED' => l10n.errorWorkspaceExpired,
        'WORKSPACE_PENDING_DELETION' => l10n.errorWorkspacePendingDeletion,
        'RATE_LIMITED' => l10n.errorRateLimited,
        'BOT_CHECK_FAILED' => l10n.errorBotCheckFailed,
        'SANDBOX_CAPACITY' => l10n.errorSandboxCapacity,
        'PASSWORD_INCORRECT' => l10n.errorPasswordIncorrect,
        'OWNER_MUST_TRANSFER' => l10n.errorOwnerMustTransfer,
        'LEAVE_OVERLAP' => l10n.errorLeaveOverlap,
        'LEAVE_INSUFFICIENT_BALANCE' => l10n.errorLeaveInsufficientBalance,
        'TICKET_CLOSED' => l10n.errorTicketClosed,
        'UNSUPPORTED_FILE_TYPE' => l10n.errorUnsupportedFileType,
        'LEAVE_INVALID_TRANSITION' => l10n.errorLeaveInvalidTransition,
        'TICKET_INVALID_TRANSITION' => l10n.errorTicketInvalidTransition,
        'TICKET_ALREADY_RATED' => l10n.errorTicketAlreadyRated,
        'TICKET_ATTACHMENT_LIMIT' => l10n.errorTicketAttachmentLimit,
        'FILE_TOO_LARGE' || 'PAYLOAD_TOO_LARGE' => l10n.errorFileTooLarge,
        'STORAGE_QUOTA_EXCEEDED' => l10n.errorStorageQuota,
        'FORBIDDEN' => l10n.errorForbidden,
        _ => l10n.errorGeneric,
      },
    };
