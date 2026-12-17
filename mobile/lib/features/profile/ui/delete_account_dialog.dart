import 'dart:async';

import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:material_ui/material_ui.dart';
import 'package:staffhub_mobile/core/l10n/failure_message.dart';
import 'package:staffhub_mobile/features/profile/profile_notifier.dart';
import 'package:staffhub_mobile/l10n/gen/app_localizations.dart';

/// Asks for the password, then deletes the account. Stays open on a wrong
/// password or a refusal, saying why.
class DeleteAccountDialog extends ConsumerStatefulWidget {
  const new({super.key});

  @override
  ConsumerState<DeleteAccountDialog> createState() =>
      _DeleteAccountDialogState();
}

class _DeleteAccountDialogState extends ConsumerState<DeleteAccountDialog> {
  final _password = TextEditingController();

  @override
  void dispose() {
    _password.dispose();
    super.dispose();
  }

  void _delete() {
    if (_password.text.isEmpty) return;
    unawaited(ref.read(deleteAccountProvider.notifier).delete(_password.text));
  }

  @override
  Widget build(BuildContext context) {
    final l10n = AppLocalizations.of(context);
    final state = ref.watch(deleteAccountProvider);
    final failure = state.failure;
    final danger = Theme.of(context).colorScheme.error;
    return AlertDialog(
      title: Text(l10n.deleteAccountTitle),
      content: SingleChildScrollView(
        child: Column(
          mainAxisSize: MainAxisSize.min,
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            Text(l10n.deleteAccountBody),
            const SizedBox(height: 16),
            TextField(
              controller: _password,
              obscureText: true,
              autofocus: true,
              enabled: !state.submitting,
              autofillHints: const [AutofillHints.password],
              textInputAction: TextInputAction.done,
              onSubmitted: (_) => _delete(),
              decoration: InputDecoration(
                labelText: l10n.fieldPassword,
                errorText: failure == null
                    ? null
                    : failureMessage(failure, l10n),
                errorMaxLines: 3,
              ),
            ),
          ],
        ),
      ),
      actions: [
        TextButton(
          onPressed: state.submitting ? null : () => Navigator.pop(context),
          child: Text(l10n.actionCancel),
        ),
        FilledButton(
          style: FilledButton.styleFrom(backgroundColor: danger),
          onPressed: state.submitting ? null : _delete,
          child: Text(l10n.deleteAccountAction),
        ),
      ],
    );
  }
}
