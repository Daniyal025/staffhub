import 'dart:async';

import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:material_ui/material_ui.dart';
import 'package:staffhub_mobile/core/formatting/dates.dart';
import 'package:staffhub_mobile/core/formatting/days.dart';
import 'package:staffhub_mobile/core/l10n/failure_message.dart';
import 'package:staffhub_mobile/core/theme/staffhub_tokens.dart';
import 'package:staffhub_mobile/core/widgets/async_body.dart';
import 'package:staffhub_mobile/features/leave/approvals_notifier.dart';
import 'package:staffhub_mobile/features/leave/leave_request_notifier.dart';
import 'package:staffhub_mobile/features/leave/models/leave.dart';
import 'package:staffhub_mobile/features/leave/ui/decision_sheet.dart';
import 'package:staffhub_mobile/features/leave/ui/leave_status_chip.dart';
import 'package:staffhub_mobile/l10n/gen/app_localizations.dart';

/// One leave request in full, with what this person may do to it.
class LeaveRequestScreen extends ConsumerWidget {
  const new({required this.requestId, super.key});

  final String requestId;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final l10n = AppLocalizations.of(context);
    final provider = leaveRequestProvider(requestId);
    return Scaffold(
      appBar: AppBar(title: Text(l10n.leaveRequestTitle)),
      body: AsyncBody<LeaveRequestView>(
        value: ref.watch(provider),
        onRetry: () => ref.invalidate(provider),
        data: (view) => _Details(view: view),
      ),
    );
  }
}

class _Details extends StatelessWidget {
  const new({required this.view});

  final LeaveRequestView view;

  @override
  Widget build(BuildContext context) {
    final l10n = AppLocalizations.of(context);
    final text = Theme.of(context).textTheme;
    final request = view.request;
    final locale = l10n.localeName;
    return ListView(
      padding: EdgeInsets.all(context.tokens.gutterNarrow),
      children: [
        Semantics(
          container: true,
          header: true,
          child: Text(request.leaveType.name, style: text.headlineSmall),
        ),
        const SizedBox(height: 8),
        LeaveStatusChip(request.status),
        const SizedBox(height: 16),
        Text(
          formatDayRange(request.startDate, request.endDate, l10n),
          style: text.titleMedium,
        ),
        Text(
          l10n.leaveWorkingDays(
            request.workingDays,
            formatDays(request.workingDays, locale),
          ),
        ),
        if (request.halfDay) Text(l10n.leaveHalfDay),
        if (request.reason case final reason?) ...[
          const SizedBox(height: 16),
          _Labelled(label: l10n.leaveReason, value: reason),
        ],
        if (request.decidedBy case final by?) ...[
          const SizedBox(height: 16),
          Text(
            l10n.leaveDecidedBy(
              leaveStatusLabel(request.status, l10n),
              by.fullName,
              request.decidedAt == null
                  ? ''
                  : formatDate(request.decidedAt!, locale),
            ),
          ),
          if (request.decisionNote case final note?)
            _Labelled(label: l10n.leaveDecisionNote, value: note),
        ],
        if (request.canDecide) ...[
          const SizedBox(height: 24),
          _DecideButtons(request: request, busy: view.action.submitting),
        ],
        if (request.canCancel) ...[
          const SizedBox(height: 24),
          _CancelButton(request: request, busy: view.action.submitting),
        ],
      ],
    );
  }
}

class _DecideButtons extends ConsumerWidget {
  const new({required this.request, required this.busy});

  final LeaveRequest request;
  final bool busy;

  Future<void> _decide(
    BuildContext context,
    WidgetRef ref,
    Decision decision,
  ) async {
    final notifier = ref.read(leaveRequestProvider(request.id).notifier);
    await decideWithSheet(
      context,
      name: request.user.fullName,
      decision: decision,
      send: (note) => notifier.decide(decision, note),
    );
  }

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final l10n = AppLocalizations.of(context);
    return OverflowBar(
      spacing: 8,
      overflowSpacing: 8,
      children: [
        OutlinedButton(
          onPressed: busy
              ? null
              : () => unawaited(_decide(context, ref, Decision.reject)),
          child: Text(l10n.rejectAction),
        ),
        FilledButton(
          onPressed: busy
              ? null
              : () => unawaited(_decide(context, ref, Decision.approve)),
          child: Text(l10n.approveAction),
        ),
      ],
    );
  }
}

class _Labelled extends StatelessWidget {
  const new({required this.label, required this.value});

  final String label;
  final String value;

  @override
  Widget build(BuildContext context) => Column(
    crossAxisAlignment: CrossAxisAlignment.start,
    children: [
      Text(
        label,
        style: Theme.of(context).textTheme.labelLarge
            ?.copyWith(color: context.tokens.inkMuted),
      ),
      Text(value),
    ],
  );
}

class _CancelButton extends ConsumerWidget {
  const new({required this.request, required this.busy});

  final LeaveRequest request;
  final bool busy;

  Future<void> _cancel(BuildContext context, WidgetRef ref) async {
    final l10n = AppLocalizations.of(context);
    final confirmed = await showDialog<bool>(
      context: context,
      builder: (context) => AlertDialog(
        title: Text(l10n.leaveCancelConfirmTitle),
        actions: [
          TextButton(
            onPressed: () => Navigator.of(context).pop(false),
            child: Text(l10n.leaveCancelKeep),
          ),
          TextButton(
            style: TextButton.styleFrom(foregroundColor: context.tokens.danger),
            onPressed: () => Navigator.of(context).pop(true),
            child: Text(l10n.leaveCancelAction),
          ),
        ],
      ),
    );
    if (confirmed != true || !context.mounted) return;
    final failure = await ref
        .read(leaveRequestProvider(request.id).notifier)
        .cancel();
    if (!context.mounted) return;
    ScaffoldMessenger.of(context)
      ..hideCurrentSnackBar()
      ..showSnackBar(
        SnackBar(
          content: Text(
            failure == null
                ? l10n.leaveCancelled
                : failureMessage(failure, l10n),
          ),
        ),
      );
  }

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final danger = context.tokens.danger;
    return OutlinedButton.icon(
      style: OutlinedButton.styleFrom(
        foregroundColor: danger,
        side: BorderSide(color: danger),
      ),
      onPressed: busy ? null : () => unawaited(_cancel(context, ref)),
      icon: const Icon(Icons.event_busy),
      label: Text(AppLocalizations.of(context).leaveCancelAction),
    );
  }
}
