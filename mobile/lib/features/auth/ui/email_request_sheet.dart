import 'dart:async';

import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:material_ui/material_ui.dart';
import 'package:staffhub_mobile/core/l10n/failure_message.dart';
import 'package:staffhub_mobile/core/result/failure.dart';
import 'package:staffhub_mobile/core/result/result.dart';
import 'package:staffhub_mobile/core/theme/staffhub_tokens.dart';
import 'package:staffhub_mobile/features/auth/ui/auth_l10n.dart';
import 'package:staffhub_mobile/features/auth/ui/email_request_notifier.dart';
import 'package:staffhub_mobile/l10n/gen/app_localizations.dart';

/// A sheet that asks for an email and sends one request: the shared body of
/// "Find my workspace" and "Forgot password?".
class EmailRequestSheet extends ConsumerStatefulWidget {
  const new({
    required this.title,
    required this.intro,
    required this.action,
    required this.confirmation,
    required this.send,
    this.initialEmail = '',
    super.key,
  });

  final String title;
  final String intro;
  final String action;
  final String confirmation;
  final String initialEmail;
  final Future<Result<void, Failure>> Function(String email) send;

  @override
  ConsumerState<EmailRequestSheet> createState() => _EmailRequestSheetState();
}

class _EmailRequestSheetState extends ConsumerState<EmailRequestSheet> {
  final _form = GlobalKey<FormState>();
  late final _email = TextEditingController(text: widget.initialEmail);

  @override
  void dispose() {
    _email.dispose();
    super.dispose();
  }

  void _submit() {
    if (!_form.currentState!.validate()) return;
    final email = _email.text.trim();
    unawaited(
      ref.read(emailRequestProvider.notifier).send(() => widget.send(email)),
    );
  }

  @override
  Widget build(BuildContext context) {
    final l10n = AppLocalizations.of(context);
    final state = ref.watch(emailRequestProvider);
    final failure = state.failure;
    final insets = MediaQuery.viewInsetsOf(context);
    return SingleChildScrollView(
      padding: EdgeInsetsDirectional.fromSTEB(
        context.tokens.spacePanel,
        context.tokens.spacePanel,
        context.tokens.spacePanel,
        context.tokens.spacePanel + insets.bottom,
      ),
      child: Form(
        key: _form,
        child: Column(
          mainAxisSize: MainAxisSize.min,
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            Text(widget.title, style: Theme.of(context).textTheme.titleLarge),
            const SizedBox(height: 8),
            if (state.done)
              Semantics(liveRegion: true, child: Text(widget.confirmation))
            else ...[
              Text(widget.intro),
              const SizedBox(height: 16),
              TextFormField(
                controller: _email,
                autofocus: true,
                keyboardType: TextInputType.emailAddress,
                autofillHints: const [AutofillHints.email],
                textInputAction: TextInputAction.done,
                decoration: InputDecoration(labelText: l10n.fieldEmail),
                validator: (value) => emailProblemText(value ?? '', l10n),
                onFieldSubmitted: (_) => _submit(),
              ),
              if (failure != null) ...[
                const SizedBox(height: 12),
                Semantics(
                  liveRegion: true,
                  child: Text(
                    failureMessage(failure, l10n),
                    style: TextStyle(color: context.tokens.danger),
                  ),
                ),
              ],
              const SizedBox(height: 16),
              FilledButton(
                onPressed: state.submitting ? null : _submit,
                child: Text(widget.action),
              ),
            ],
          ],
        ),
      ),
    );
  }
}

/// Opens an [EmailRequestSheet].
Future<void> showEmailRequestSheet(
  BuildContext context,
  EmailRequestSheet sheet,
) => showModalBottomSheet<void>(
  context: context,
  isScrollControlled: true,
  showDragHandle: true,
  builder: (_) => sheet,
);
