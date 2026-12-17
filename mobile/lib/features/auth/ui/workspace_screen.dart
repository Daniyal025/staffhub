import 'dart:async';

import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import 'package:material_ui/material_ui.dart';
import 'package:staffhub_mobile/app/routes.dart';
import 'package:staffhub_mobile/core/l10n/failure_message.dart';
import 'package:staffhub_mobile/core/theme/staffhub_tokens.dart';
import 'package:staffhub_mobile/features/auth/models/workspace_slug.dart';
import 'package:staffhub_mobile/features/auth/ui/auth_l10n.dart';
import 'package:staffhub_mobile/features/auth/ui/find_workspace_sheet.dart';
import 'package:staffhub_mobile/features/auth/ui/workspace_notifier.dart';
import 'package:staffhub_mobile/l10n/gen/app_localizations.dart';

/// Asks which workspace to sign in to.
class WorkspaceScreen extends ConsumerStatefulWidget {
  const new({super.key});

  @override
  ConsumerState<WorkspaceScreen> createState() => _WorkspaceScreenState();
}

class _WorkspaceScreenState extends ConsumerState<WorkspaceScreen> {
  final _form = GlobalKey<FormState>();
  final _name = TextEditingController();

  @override
  void dispose() {
    _name.dispose();
    super.dispose();
  }

  Future<void> _submit() async {
    if (!_form.currentState!.validate()) return;
    final found = await ref
        .read(workspaceNotifierProvider.notifier)
        .enter(normaliseWorkspaceSlug(_name.text));
    if (found && mounted) context.go(Routes.login);
  }

  @override
  Widget build(BuildContext context) {
    final l10n = AppLocalizations.of(context);
    final state = ref.watch(workspaceNotifierProvider);
    final failure = state.failure;
    return Scaffold(
      appBar: AppBar(
        leading: BackButton(onPressed: () => context.go(Routes.welcome)),
      ),
      body: SafeArea(
        child: Center(
          child: SingleChildScrollView(
            padding: EdgeInsets.all(context.tokens.spacePanel),
            child: ConstrainedBox(
              constraints: const BoxConstraints(maxWidth: 420),
              child: Form(
                key: _form,
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.stretch,
                  children: [
                    Text(
                      l10n.workspaceTitle,
                      style: Theme.of(context).textTheme.headlineSmall,
                    ),
                    const SizedBox(height: 24),
                    TextFormField(
                      controller: _name,
                      autofocus: true,
                      autocorrect: false,
                      textInputAction: TextInputAction.go,
                      decoration: InputDecoration(
                        labelText: l10n.fieldWorkspace,
                        helperText: l10n.fieldWorkspaceHint,
                        helperMaxLines: 3,
                        errorMaxLines: 3,
                        errorText: failure == null
                            ? null
                            : failureMessage(failure, l10n),
                      ),
                      validator: (value) =>
                          workspaceProblemText(value ?? '', l10n),
                      onChanged: (_) =>
                          ref.read(workspaceNotifierProvider.notifier).edited(),
                      onFieldSubmitted: (_) => unawaited(_submit()),
                    ),
                    const SizedBox(height: 24),
                    FilledButton(
                      onPressed: state.submitting
                          ? null
                          : () => unawaited(_submit()),
                      child: Text(l10n.actionContinue),
                    ),
                    const SizedBox(height: 12),
                    TextButton(
                      onPressed: () =>
                          unawaited(showFindWorkspaceSheet(context, ref)),
                      child: Text(l10n.findWorkspaceTitle),
                    ),
                  ],
                ),
              ),
            ),
          ),
        ),
      ),
    );
  }
}
