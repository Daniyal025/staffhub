import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:material_ui/material_ui.dart';
import 'package:staffhub_mobile/core/storage/workspace_prefs.dart';
import 'package:staffhub_mobile/features/auth/data/workspace_repository.dart';
import 'package:staffhub_mobile/features/auth/ui/email_request_sheet.dart';
import 'package:staffhub_mobile/l10n/gen/app_localizations.dart';

/// Emails a set-password link for an account in [workspace].
Future<void> showForgotPasswordSheet(
  BuildContext context,
  WidgetRef ref, {
  required RememberedWorkspace workspace,
  required String email,
}) {
  final l10n = AppLocalizations.of(context);
  final repository = ref.read(workspaceRepositoryProvider);
  return showEmailRequestSheet(
    context,
    EmailRequestSheet(
      title: l10n.forgotPasswordTitle,
      intro: l10n.forgotPasswordIntro,
      action: l10n.forgotPasswordAction,
      confirmation: l10n.forgotPasswordSent,
      initialEmail: email,
      send: (email) => repository.requestPasswordReset(
        workspace: workspace.slug,
        email: email,
      ),
    ),
  );
}
