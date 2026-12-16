import 'package:staffhub_mobile/core/result/failure.dart';
import 'package:staffhub_mobile/l10n/gen/app_localizations.dart';

/// The words a person sees for [failure].
String failureMessage(Failure failure, AppLocalizations l10n) =>
    switch (failure) {
      NetworkFailure() => l10n.errorNetwork,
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
        _ => l10n.errorGeneric,
      },
    };
