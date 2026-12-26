import 'package:material_ui/material_ui.dart';
import 'package:staffhub_mobile/core/theme/staffhub_tokens.dart';
import 'package:staffhub_mobile/features/leave/models/leave.dart';
import 'package:staffhub_mobile/l10n/gen/app_localizations.dart';

/// The word for [status].
String leaveStatusLabel(LeaveStatus status, AppLocalizations l10n) =>
    switch (status) {
      LeaveStatus.pending => l10n.leaveStatusPending,
      LeaveStatus.approved => l10n.leaveStatusApproved,
      LeaveStatus.rejected => l10n.leaveStatusRejected,
      LeaveStatus.cancelled => l10n.leaveStatusCancelled,
    };

/// A request's status as an icon and a word, never colour alone.
class LeaveStatusChip extends StatelessWidget {
  const new(this.status, {super.key});

  final LeaveStatus status;

  @override
  Widget build(BuildContext context) {
    final tokens = context.tokens;
    final (icon, colour) = switch (status) {
      LeaveStatus.pending => (Icons.schedule, tokens.warning),
      LeaveStatus.approved => (Icons.check_circle, tokens.success),
      LeaveStatus.rejected => (Icons.cancel, tokens.danger),
      LeaveStatus.cancelled => (Icons.block, tokens.inkMuted),
    };
    return Row(
      mainAxisSize: MainAxisSize.min,
      children: [
        Icon(icon, size: 16, color: colour),
        const SizedBox(width: 4),
        Flexible(
          child: Text(
            leaveStatusLabel(status, AppLocalizations.of(context)),
            style: Theme.of(context).textTheme.labelLarge,
          ),
        ),
      ],
    );
  }
}
