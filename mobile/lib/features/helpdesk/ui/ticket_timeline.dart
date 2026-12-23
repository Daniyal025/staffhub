import 'package:material_ui/material_ui.dart';
import 'package:staffhub_mobile/core/formatting/dates.dart';
import 'package:staffhub_mobile/core/theme/staffhub_tokens.dart';
import 'package:staffhub_mobile/features/helpdesk/models/ticket.dart';
import 'package:staffhub_mobile/l10n/gen/app_localizations.dart';

/// What an event did, in words.
String ticketEventText(TicketEvent event, AppLocalizations l10n) =>
    switch (event.type) {
      TicketEventType.created => l10n.ticketEventCreated,
      TicketEventType.statusChanged => l10n.ticketEventStatusChanged(
        event.from ?? '',
        event.to ?? '',
      ),
      TicketEventType.priorityChanged => l10n.ticketEventPriorityChanged(
        event.from ?? '',
        event.to ?? '',
      ),
      TicketEventType.categoryChanged => l10n.ticketEventCategoryChanged(
        event.from ?? '',
        event.to ?? '',
      ),
      TicketEventType.assigned => switch (event.to) {
        final String name when name.isNotEmpty => l10n.ticketEventAssigned(
          name,
        ),
        _ => l10n.ticketEventUnassigned,
      },
      TicketEventType.attachmentAdded => l10n.ticketEventAttachmentAdded,
      TicketEventType.rated => l10n.ticketEventRated,
    };

/// Comments and events, oldest first, as one story.
class TicketTimeline extends StatelessWidget {
  const new({required this.comments, required this.events, super.key});

  final List<TicketComment> comments;
  final List<TicketEvent> events;

  @override
  Widget build(BuildContext context) {
    final entries = <(DateTime, Widget)>[
      for (final event in events) (event.createdAt, _EventEntry(event)),
      for (final comment in comments)
        (comment.createdAt, _CommentEntry(comment)),
    ]..sort((a, b) => a.$1.compareTo(b.$1));
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [for (final (_, entry) in entries) entry],
    );
  }
}

class _Byline extends StatelessWidget {
  const new({required this.name, required this.at});

  final String? name;
  final DateTime at;

  @override
  Widget build(BuildContext context) {
    final l10n = AppLocalizations.of(context);
    final date = formatDate(at, l10n.localeName);
    return Text(
      name == null ? date : l10n.ticketActivityBy(name!, date),
      style: Theme.of(context).textTheme.bodySmall
          ?.copyWith(color: context.tokens.inkMuted),
    );
  }
}

class _EventEntry extends StatelessWidget {
  const new(this.event);

  final TicketEvent event;

  @override
  Widget build(BuildContext context) => Padding(
    padding: const EdgeInsets.symmetric(vertical: 8),
    child: Row(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Icon(Icons.history, size: 20, color: context.tokens.inkMuted),
        const SizedBox(width: 12),
        Expanded(
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Text(ticketEventText(event, AppLocalizations.of(context))),
              _Byline(name: event.actor?.fullName, at: event.createdAt),
            ],
          ),
        ),
      ],
    ),
  );
}

class _CommentEntry extends StatelessWidget {
  const new(this.comment);

  final TicketComment comment;

  @override
  Widget build(BuildContext context) {
    final l10n = AppLocalizations.of(context);
    final tokens = context.tokens;
    return Card(
      margin: const EdgeInsets.symmetric(vertical: 8),
      child: Padding(
        padding: const EdgeInsets.all(12),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            if (comment.isInternal)
              Row(
                mainAxisSize: MainAxisSize.min,
                children: [
                  Icon(Icons.lock_outline, size: 16, color: tokens.warning),
                  const SizedBox(width: 4),
                  Text(
                    l10n.ticketInternalNote,
                    style: Theme.of(context).textTheme.labelLarge,
                  ),
                ],
              ),
            _Byline(name: comment.author?.fullName, at: comment.createdAt),
            const SizedBox(height: 4),
            Text(comment.body),
          ],
        ),
      ),
    );
  }
}
