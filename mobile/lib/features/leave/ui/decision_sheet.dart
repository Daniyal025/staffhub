import 'dart:async';

import 'package:material_ui/material_ui.dart';
import 'package:staffhub_mobile/core/l10n/failure_message.dart';
import 'package:staffhub_mobile/core/result/failure.dart';
import 'package:staffhub_mobile/core/theme/staffhub_tokens.dart';
import 'package:staffhub_mobile/features/leave/approvals_notifier.dart';
import 'package:staffhub_mobile/l10n/gen/app_localizations.dart';

/// The longest decision note the API accepts.
const maxDecisionNoteLength = 500;

/// What became of a decision the sheet sent.
@immutable
class DecisionOutcome {
  const new(this.failure);

  /// Why it failed, or null when it was recorded.
  final Failure? failure;
}

/// Asks for a note and sends [decision] on [name]'s request through [send].
/// Answers with the outcome, or null when the sheet was closed unsent.
Future<DecisionOutcome?> showDecisionSheet(
  BuildContext context, {
  required String name,
  required Decision decision,
  required Future<Failure?> Function(String? note) send,
}) => showModalBottomSheet<DecisionOutcome>(
  context: context,
  isScrollControlled: true,
  showDragHandle: true,
  builder: (_) => DecisionSheet(name: name, decision: decision, send: send),
);

/// Asks for a note, sends [decision] through [send], and says in a snack
/// bar what it did. The snack bar outlives the row that asked, which may
/// leave the list once decided.
Future<void> decideWithSheet(
  BuildContext context, {
  required String name,
  required Decision decision,
  required Future<Failure?> Function(String? note) send,
}) async {
  final messenger = ScaffoldMessenger.of(context);
  final l10n = AppLocalizations.of(context);
  final outcome = await showDecisionSheet(
    context,
    name: name,
    decision: decision,
    send: send,
  );
  if (outcome == null) return;
  final failure = outcome.failure;
  messenger
    ..hideCurrentSnackBar()
    ..showSnackBar(
      SnackBar(
        content: Text(switch ((failure, decision)) {
          (final Failure failure, _) => failureMessage(failure, l10n),
          (null, Decision.approve) => l10n.approvedSnack,
          (null, Decision.reject) => l10n.rejectedSnack,
        }),
      ),
    );
}

/// Approve with an optional note, or reject with a required reason.
class DecisionSheet extends StatefulWidget {
  const new({
    required this.name,
    required this.decision,
    required this.send,
    super.key,
  });

  final String name;
  final Decision decision;
  final Future<Failure?> Function(String? note) send;

  @override
  State<DecisionSheet> createState() => _DecisionSheetState();
}

class _DecisionSheetState extends State<DecisionSheet> {
  final _form = GlobalKey<FormState>();
  final _note = TextEditingController();
  bool _sending = false;

  @override
  void dispose() {
    _note.dispose();
    super.dispose();
  }

  Future<void> _submit() async {
    if (_sending || !_form.currentState!.validate()) return;
    setState(() => _sending = true);
    final note = _note.text.trim();
    final failure = await widget.send(note.isEmpty ? null : note);
    if (mounted) Navigator.of(context).pop(DecisionOutcome(failure));
  }

  @override
  Widget build(BuildContext context) {
    final l10n = AppLocalizations.of(context);
    final rejecting = widget.decision == Decision.reject;
    return Padding(
      padding: EdgeInsetsDirectional.fromSTEB(
        context.tokens.gutterNarrow,
        0,
        context.tokens.gutterNarrow,
        MediaQuery.viewInsetsOf(context).bottom + 16,
      ),
      child: Form(
        key: _form,
        child: SingleChildScrollView(
          child: Column(
            mainAxisSize: MainAxisSize.min,
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              Semantics(
                container: true,
                header: true,
                child: Text(
                  rejecting
                      ? l10n.rejectTitle(widget.name)
                      : l10n.approveTitle(widget.name),
                  style: Theme.of(context).textTheme.titleLarge,
                ),
              ),
              const SizedBox(height: 16),
              TextFormField(
                controller: _note,
                maxLength: maxDecisionNoteLength,
                maxLines: 3,
                minLines: 1,
                decoration: InputDecoration(
                  labelText: rejecting
                      ? l10n.decisionReason
                      : l10n.decisionNote,
                ),
                validator: (value) =>
                    rejecting && (value == null || value.trim().isEmpty)
                    ? l10n.decisionReasonRequired
                    : null,
              ),
              const SizedBox(height: 16),
              FilledButton(
                style: rejecting
                    ? FilledButton.styleFrom(
                        backgroundColor: context.tokens.danger,
                      )
                    : null,
                onPressed: _sending ? null : () => unawaited(_submit()),
                child: Text(rejecting ? l10n.rejectAction : l10n.approveAction),
              ),
            ],
          ),
        ),
      ),
    );
  }
}
