import 'dart:async';

import 'package:flutter/services.dart' show TextInput;
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import 'package:material_ui/material_ui.dart';
import 'package:staffhub_mobile/app/routes.dart';
import 'package:staffhub_mobile/core/l10n/failure_message.dart';
import 'package:staffhub_mobile/core/storage/workspace_prefs.dart';
import 'package:staffhub_mobile/core/theme/staffhub_tokens.dart';
import 'package:staffhub_mobile/core/widgets/async_body.dart';
import 'package:staffhub_mobile/features/auth/data/workspace_repository.dart';
import 'package:staffhub_mobile/features/auth/ui/auth_l10n.dart';
import 'package:staffhub_mobile/features/auth/ui/forgot_password_sheet.dart';
import 'package:staffhub_mobile/features/auth/ui/login_notifier.dart';
import 'package:staffhub_mobile/features/auth/ui/session_ended_banner.dart';
import 'package:staffhub_mobile/l10n/gen/app_localizations.dart';

/// Signs in to the remembered workspace.
class LoginScreen extends ConsumerWidget {
  const new({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) => Scaffold(
    body: SafeArea(
      child: AsyncBody<RememberedWorkspace?>(
        value: ref.watch(rememberedWorkspaceProvider),
        onRetry: () => ref.invalidate(rememberedWorkspaceProvider),
        data: (workspace) => workspace == null
            ? const LoadingPanel()
            : _LoginForm(workspace: workspace),
      ),
    ),
  );
}

class _LoginForm extends ConsumerStatefulWidget {
  const new({required this.workspace});

  final RememberedWorkspace workspace;

  @override
  ConsumerState<_LoginForm> createState() => _LoginFormState();
}

class _LoginFormState extends ConsumerState<_LoginForm> {
  final _form = GlobalKey<FormState>();
  final _email = TextEditingController();
  final _password = TextEditingController();
  bool _showPassword = false;

  @override
  void dispose() {
    _email.dispose();
    _password.dispose();
    super.dispose();
  }

  void _submit() {
    if (!_form.currentState!.validate()) return;
    TextInput.finishAutofillContext();
    unawaited(
      ref
          .read(loginNotifierProvider.notifier)
          .signIn(
            workspace: widget.workspace,
            email: _email.text,
            password: _password.text,
          ),
    );
  }

  Future<void> _changeWorkspace() async {
    await ref.read(loginNotifierProvider.notifier).changeWorkspace();
    if (mounted) context.go(Routes.workspace);
  }

  @override
  Widget build(BuildContext context) {
    final l10n = AppLocalizations.of(context);
    final state = ref.watch(loginNotifierProvider);
    final failure = state.failure;
    final text = Theme.of(context).textTheme;
    return Center(
      child: SingleChildScrollView(
        padding: EdgeInsets.all(context.tokens.spacePanel),
        child: ConstrainedBox(
          constraints: const BoxConstraints(maxWidth: 420),
          child: AutofillGroup(
            child: Form(
              key: _form,
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.stretch,
                children: [
                  const SessionEndedBanner(),
                  Text(
                    l10n.loginTitle(widget.workspace.name),
                    style: text.headlineSmall,
                  ),
                  const SizedBox(height: 4),
                  Text(
                    widget.workspace.slug,
                    style: text.bodyMedium?.copyWith(
                      color: context.tokens.inkMuted,
                    ),
                  ),
                  Align(
                    alignment: AlignmentDirectional.centerStart,
                    child: TextButton(
                      onPressed: () => unawaited(_changeWorkspace()),
                      child: Text(l10n.actionChangeWorkspace),
                    ),
                  ),
                  const SizedBox(height: 16),
                  TextFormField(
                    controller: _email,
                    keyboardType: TextInputType.emailAddress,
                    autocorrect: false,
                    autofillHints: const [AutofillHints.email],
                    textInputAction: TextInputAction.next,
                    decoration: InputDecoration(labelText: l10n.fieldEmail),
                    validator: (value) => emailProblemText(value ?? '', l10n),
                  ),
                  const SizedBox(height: 16),
                  TextFormField(
                    controller: _password,
                    obscureText: !_showPassword,
                    autocorrect: false,
                    enableSuggestions: false,
                    autofillHints: const [AutofillHints.password],
                    textInputAction: TextInputAction.done,
                    decoration: InputDecoration(
                      labelText: l10n.fieldPassword,
                      suffixIcon: IconButton(
                        tooltip: _showPassword
                            ? l10n.actionHidePassword
                            : l10n.actionShowPassword,
                        icon: Icon(
                          _showPassword
                              ? Icons.visibility_off_outlined
                              : Icons.visibility_outlined,
                        ),
                        onPressed: () =>
                            setState(() => _showPassword = !_showPassword),
                      ),
                    ),
                    validator: (value) => (value ?? '').isEmpty
                        ? l10n.validationPasswordEmpty
                        : null,
                    onFieldSubmitted: (_) => _submit(),
                  ),
                  if (failure != null) ...[
                    const SizedBox(height: 16),
                    Semantics(
                      liveRegion: true,
                      child: Text(
                        failureMessage(failure, l10n),
                        style: TextStyle(color: context.tokens.danger),
                      ),
                    ),
                  ],
                  const SizedBox(height: 24),
                  FilledButton(
                    onPressed: state.submitting ? null : _submit,
                    child: Text(l10n.actionSignIn),
                  ),
                  const SizedBox(height: 8),
                  TextButton(
                    onPressed: () => unawaited(
                      showForgotPasswordSheet(
                        context,
                        ref,
                        workspace: widget.workspace,
                        email: _email.text.trim(),
                      ),
                    ),
                    child: Text(l10n.actionForgotPassword),
                  ),
                ],
              ),
            ),
          ),
        ),
      ),
    );
  }
}
