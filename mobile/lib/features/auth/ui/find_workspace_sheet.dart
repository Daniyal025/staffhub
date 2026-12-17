import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:material_ui/material_ui.dart';
import 'package:staffhub_mobile/features/auth/data/workspace_repository.dart';
import 'package:staffhub_mobile/features/auth/ui/email_request_sheet.dart';
import 'package:staffhub_mobile/l10n/gen/app_localizations.dart';

/// Emails someone the workspaces their address belongs to.
Future<void> showFindWorkspaceSheet(BuildContext context, WidgetRef ref) {
  final l10n = AppLocalizations.of(context);
  final repository = ref.read(workspaceRepositoryProvider);
  return showEmailRequestSheet(
    context,
    EmailRequestSheet(
      title: l10n.findWorkspaceTitle,
      intro: l10n.findWorkspaceIntro,
      action: l10n.findWorkspaceAction,
      confirmation: l10n.findWorkspaceSent,
      send: repository.findWorkspaces,
    ),
  );
}
