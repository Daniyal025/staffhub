import 'dart:async';

import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:material_ui/material_ui.dart';
import 'package:staffhub_mobile/core/l10n/failure_message.dart';
import 'package:staffhub_mobile/core/models/user_summary.dart';
import 'package:staffhub_mobile/core/result/failure.dart';
import 'package:staffhub_mobile/features/helpdesk/assignees_provider.dart';
import 'package:staffhub_mobile/features/helpdesk/models/ticket.dart';
import 'package:staffhub_mobile/features/helpdesk/ticket_notifier.dart';
import 'package:staffhub_mobile/features/helpdesk/ui/ticket_chips.dart';
import 'package:staffhub_mobile/l10n/gen/app_localizations.dart';

/// The value the assignee menu uses for "Unassigned".
const _nobody = '';

/// Status, priority and assignee, for those who manage tickets. Each change
/// saves at once; a refused change goes back to what it was.
class TicketAdminPanel extends ConsumerStatefulWidget {
  const new(this.ticket, {super.key});

  final Ticket ticket;

  @override
  ConsumerState<TicketAdminPanel> createState() => _TicketAdminPanelState();
}

class _TicketAdminPanelState extends ConsumerState<TicketAdminPanel> {
  // What the menus show while a change is being saved.
  TicketStatus? _status;
  TicketPriority? _priority;
  String? _assigneeId;

  Future<void> _save(Future<Failure?> Function(TicketNotifier) change) async {
    final l10n = AppLocalizations.of(context);
    final messenger = ScaffoldMessenger.of(context);
    final failure = await change(
      ref.read(ticketProvider(widget.ticket.id).notifier),
    );
    if (!mounted) return;
    setState(() {
      _status = null;
      _priority = null;
      _assigneeId = null;
    });
    messenger
      ..hideCurrentSnackBar()
      ..showSnackBar(
        SnackBar(
          content: Text(
            failure == null ? l10n.ticketSaved : failureMessage(failure, l10n),
          ),
        ),
      );
  }

  @override
  Widget build(BuildContext context) {
    final l10n = AppLocalizations.of(context);
    final ticket = widget.ticket;
    final busy = ref.watch(
      ticketProvider(ticket.id)
          .select((view) => view.value?.action.submitting ?? false),
    );
    final assignees =
        ref.watch(assigneesProvider).value ?? const <UserSummary>[];
    final current = ticket.assignee;
    final people = [
      if (current != null && !assignees.any((p) => p.id == current.id)) current,
      ...assignees,
    ];
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        _Menu<TicketStatus>(
          label: l10n.ticketAdminStatus,
          value: _status ?? ticket.status,
          items: {
            for (final status in TicketStatus.values)
              if (status == ticket.status ||
                  ticket.status.movesTo.contains(status))
                status: ticketStatusLabel(status, l10n),
          },
          onChanged: busy
              ? null
              : (status) {
                  if (status == ticket.status) return;
                  setState(() => _status = status);
                  unawaited(_save((n) => n.manage(status: status)));
                },
        ),
        const SizedBox(height: 12),
        _Menu<TicketPriority>(
          label: l10n.ticketAdminPriority,
          value: _priority ?? ticket.priority,
          items: {
            for (final priority in TicketPriority.values)
              priority: ticketPriorityLabel(priority, l10n),
          },
          onChanged: busy
              ? null
              : (priority) {
                  if (priority == ticket.priority) return;
                  setState(() => _priority = priority);
                  unawaited(_save((n) => n.manage(priority: priority)));
                },
        ),
        const SizedBox(height: 12),
        _Menu<String>(
          label: l10n.ticketAdminAssignee,
          value: _assigneeId ?? current?.id ?? _nobody,
          items: {
            _nobody: l10n.ticketUnassigned,
            for (final person in people) person.id: person.fullName,
          },
          onChanged: busy
              ? null
              : (id) {
                  if (id == (current?.id ?? _nobody)) return;
                  setState(() => _assigneeId = id);
                  unawaited(
                    _save(
                      (n) => n.manage(assigneeId: id == _nobody ? null : id),
                    ),
                  );
                },
        ),
      ],
    );
  }
}

/// A labelled menu whose value is held by its owner.
class _Menu<T> extends StatelessWidget {
  const new({
    required this.label,
    required this.value,
    required this.items,
    required this.onChanged,
  });

  final String label;
  final T value;
  final Map<T, String> items;
  final ValueChanged<T>? onChanged;

  @override
  Widget build(BuildContext context) => InputDecorator(
    decoration: InputDecoration(labelText: label),
    child: DropdownButtonHideUnderline(
      child: DropdownButton<T>(
        value: value,
        isExpanded: true,
        isDense: true,
        items: [
          for (final MapEntry(:key, :value) in items.entries)
            DropdownMenuItem(value: key, child: Text(value)),
        ],
        onChanged: onChanged == null
            ? null
            : (choice) {
                if (choice != null) onChanged!(choice);
              },
      ),
    ),
  );
}
