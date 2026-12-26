import 'package:material_ui/material_ui.dart';
import 'package:staffhub_mobile/core/theme/staffhub_tokens.dart';
import 'package:staffhub_mobile/features/helpdesk/models/ticket.dart';
import 'package:staffhub_mobile/l10n/gen/app_localizations.dart';

/// The word for [status].
String ticketStatusLabel(TicketStatus status, AppLocalizations l10n) =>
    switch (status) {
      TicketStatus.open => l10n.ticketStatusOpen,
      TicketStatus.inProgress => l10n.ticketStatusInProgress,
      TicketStatus.resolved => l10n.ticketStatusResolved,
      TicketStatus.closed => l10n.ticketStatusClosed,
    };

/// The word for [priority].
String ticketPriorityLabel(TicketPriority priority, AppLocalizations l10n) =>
    switch (priority) {
      TicketPriority.low => l10n.ticketPriorityLow,
      TicketPriority.medium => l10n.ticketPriorityMedium,
      TicketPriority.high => l10n.ticketPriorityHigh,
      TicketPriority.urgent => l10n.ticketPriorityUrgent,
    };

/// An icon and a word, never colour alone.
class _IconLabel extends StatelessWidget {
  const new({required this.icon, required this.colour, required this.label});

  final IconData icon;
  final Color colour;
  final String label;

  @override
  Widget build(BuildContext context) => Row(
    mainAxisSize: MainAxisSize.min,
    children: [
      Icon(icon, size: 16, color: colour),
      const SizedBox(width: 4),
      Flexible(
        child: Text(label, style: Theme.of(context).textTheme.labelLarge),
      ),
    ],
  );
}

/// A ticket's status.
class TicketStatusChip extends StatelessWidget {
  const new(this.status, {super.key});

  final TicketStatus status;

  @override
  Widget build(BuildContext context) {
    final tokens = context.tokens;
    final (icon, colour) = switch (status) {
      TicketStatus.open => (Icons.radio_button_unchecked, tokens.warning),
      TicketStatus.inProgress => (Icons.autorenew, tokens.warning),
      TicketStatus.resolved => (Icons.check_circle, tokens.success),
      TicketStatus.closed => (Icons.block, tokens.inkMuted),
    };
    return _IconLabel(
      icon: icon,
      colour: colour,
      label: ticketStatusLabel(status, AppLocalizations.of(context)),
    );
  }
}

/// A ticket's priority.
class TicketPriorityChip extends StatelessWidget {
  const new(this.priority, {super.key});

  final TicketPriority priority;

  @override
  Widget build(BuildContext context) {
    final tokens = context.tokens;
    final (icon, colour) = switch (priority) {
      TicketPriority.low => (Icons.keyboard_arrow_down, tokens.inkMuted),
      TicketPriority.medium => (Icons.drag_handle, tokens.inkMuted),
      TicketPriority.high => (Icons.keyboard_arrow_up, tokens.warning),
      TicketPriority.urgent => (Icons.priority_high, tokens.danger),
    };
    return _IconLabel(
      icon: icon,
      colour: colour,
      label: ticketPriorityLabel(priority, AppLocalizations.of(context)),
    );
  }
}

/// "Overdue", with a warning icon.
class OverdueChip extends StatelessWidget {
  const new({super.key});

  @override
  Widget build(BuildContext context) => _IconLabel(
    icon: Icons.warning_amber,
    colour: context.tokens.danger,
    label: AppLocalizations.of(context).ticketOverdue,
  );
}

/// A ticket's status, priority and, when late, "Overdue", side by side.
class TicketChips extends StatelessWidget {
  const new(this.ticket, {super.key});

  final Ticket ticket;

  @override
  Widget build(BuildContext context) => Wrap(
    spacing: 12,
    runSpacing: 4,
    children: [
      TicketStatusChip(ticket.status),
      TicketPriorityChip(ticket.priority),
      if (ticket.isOverdue) const OverdueChip(),
    ],
  );
}
