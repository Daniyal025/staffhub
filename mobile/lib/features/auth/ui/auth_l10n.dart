import 'package:staffhub_mobile/core/api/session_end_reason.dart';
import 'package:staffhub_mobile/core/validation/email.dart';
import 'package:staffhub_mobile/features/auth/models/workspace_slug.dart';
import 'package:staffhub_mobile/l10n/gen/app_localizations.dart';

/// Words for what is wrong with a typed email, or null when nothing is.
String? emailProblemText(String input, AppLocalizations l10n) =>
    switch (validateEmail(input)) {
      EmailProblem.empty => l10n.validationEmailEmpty,
      EmailProblem.invalid => l10n.validationEmailInvalid,
      null => null,
    };

/// Words for what is wrong with a typed workspace name, or null.
String? workspaceProblemText(String input, AppLocalizations l10n) =>
    switch (validateWorkspaceSlug(normaliseWorkspaceSlug(input))) {
      WorkspaceSlugProblem.empty => l10n.validationWorkspaceEmpty,
      WorkspaceSlugProblem.invalid => l10n.validationWorkspaceInvalid,
      null => null,
    };

/// Why sign-in is showing, in words.
String sessionEndText(SessionEndReason reason, AppLocalizations l10n) =>
    switch (reason) {
      SessionEndReason.expired => l10n.sessionEndedExpired,
      SessionEndReason.demoClosed => l10n.errorWorkspaceExpired,
      SessionEndReason.suspended => l10n.errorWorkspaceSuspended,
      SessionEndReason.pendingDeletion => l10n.errorWorkspacePendingDeletion,
      SessionEndReason.disabled => l10n.errorAccountDisabled,
      SessionEndReason.deleted => l10n.sessionEndedDeleted,
    };
