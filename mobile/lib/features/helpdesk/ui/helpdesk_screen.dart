import 'dart:async';

import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import 'package:material_ui/material_ui.dart';
import 'package:staffhub_mobile/app/routes.dart';
import 'package:staffhub_mobile/core/l10n/failure_message.dart';
import 'package:staffhub_mobile/core/state/paged_list.dart';
import 'package:staffhub_mobile/core/theme/staffhub_tokens.dart';
import 'package:staffhub_mobile/core/widgets/async_body.dart';
import 'package:staffhub_mobile/core/widgets/headered_list.dart';
import 'package:staffhub_mobile/features/helpdesk/models/ticket.dart';
import 'package:staffhub_mobile/features/helpdesk/tickets_notifier.dart';
import 'package:staffhub_mobile/features/helpdesk/ui/ticket_chips.dart';
import 'package:staffhub_mobile/l10n/gen/app_localizations.dart';

/// This person's helpdesk tickets.
class HelpdeskScreen extends ConsumerWidget {
  const new({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final l10n = AppLocalizations.of(context);
    final status = ref.watch(ticketFilterProvider);
    final provider = myTicketsProvider(status);
    return Scaffold(
      floatingActionButton: FloatingActionButton.extended(
        onPressed: () => unawaited(context.push(Routes.newTicket)),
        icon: const Icon(Icons.add),
        label: Text(l10n.helpdeskNewTicket),
      ),
      body: HeaderedList<PagedList<Ticket>>(
        header: const _Header(),
        value: ref.watch(provider),
        onRetry: () => ref.invalidate(provider),
        isEmpty: (tickets) => tickets.items.isEmpty,
        empty: Padding(
          padding: EdgeInsets.all(context.tokens.spacePanel),
          child: Text(
            status == null ? l10n.helpdeskEmpty : l10n.helpdeskEmptyFiltered,
            textAlign: TextAlign.center,
          ),
        ),
        onRefresh: () => ref.read(provider.notifier).refresh(),
        onNearEnd: () => unawaited(ref.read(provider.notifier).loadMore()),
        itemCount: (tickets) => tickets.items.length + 1,
        itemBuilder: (context, tickets, index) => index < tickets.items.length
            ? TicketTile(tickets.items[index])
            : _Footer(tickets: tickets, status: status),
      ),
    );
  }
}

class _Header extends ConsumerWidget {
  const new();

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final l10n = AppLocalizations.of(context);
    final gutter = context.tokens.gutterNarrow;
    final status = ref.watch(ticketFilterProvider);
    return Padding(
      padding: EdgeInsetsDirectional.fromSTEB(gutter, gutter, gutter, 8),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Semantics(
            container: true,
            header: true,
            child: Text(
              l10n.helpdeskYourTickets,
              style: Theme.of(context).textTheme.titleMedium,
            ),
          ),
          const SizedBox(height: 8),
          Wrap(
            spacing: 8,
            runSpacing: 8,
            children: [
              for (final choice in <TicketStatus?>[
                null,
                ...TicketStatus.values,
              ])
                ChoiceChip(
                  label: Text(
                    choice == null
                        ? l10n.helpdeskFilterAll
                        : ticketStatusLabel(choice, l10n),
                  ),
                  selected: choice == status,
                  onSelected: (_) =>
                      ref.read(ticketFilterProvider.notifier).status = choice,
                ),
            ],
          ),
        ],
      ),
    );
  }
}

/// One ticket in a list.
class TicketTile extends StatelessWidget {
  const new(this.ticket, {super.key});

  final Ticket ticket;

  @override
  Widget build(BuildContext context) {
    final text = Theme.of(context).textTheme;
    return ListTile(
      onTap: () => context.push(Routes.ticketPath(ticket.id)),
      title: Text(ticket.subject),
      subtitle: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Text(
            ticket.reference,
            style: text.labelMedium?.copyWith(color: context.tokens.inkMuted),
          ),
          Text(ticket.category.name),
          const SizedBox(height: 4),
          TicketChips(ticket),
        ],
      ),
    );
  }
}

class _Footer extends ConsumerWidget {
  const new({required this.tickets, required this.status});

  final PagedList<Ticket> tickets;
  final TicketStatus? status;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final failure = tickets.loadMoreFailure;
    if (failure != null) {
      return ErrorPanel(
        message: failureMessage(failure, AppLocalizations.of(context)),
        onRetry: () =>
            unawaited(ref.read(myTicketsProvider(status).notifier).loadMore()),
      );
    }
    if (!tickets.hasMore) return const SizedBox(height: 96);
    return const Padding(
      padding: EdgeInsets.all(16),
      child: Center(child: CircularProgressIndicator()),
    );
  }
}
