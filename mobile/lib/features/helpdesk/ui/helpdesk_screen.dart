import 'dart:async';

import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import 'package:material_ui/material_ui.dart';
import 'package:staffhub_mobile/app/routes.dart';
import 'package:staffhub_mobile/core/l10n/failure_message.dart';
import 'package:staffhub_mobile/core/state/paged_list.dart';
import 'package:staffhub_mobile/core/theme/staffhub_tokens.dart';
import 'package:staffhub_mobile/core/validation/search.dart';
import 'package:staffhub_mobile/core/widgets/async_body.dart';
import 'package:staffhub_mobile/core/widgets/headered_list.dart';
import 'package:staffhub_mobile/features/auth/auth_controller.dart';
import 'package:staffhub_mobile/features/auth/models/public_user.dart';
import 'package:staffhub_mobile/features/helpdesk/models/ticket.dart';
import 'package:staffhub_mobile/features/helpdesk/queue_notifier.dart';
import 'package:staffhub_mobile/features/helpdesk/tickets_notifier.dart';
import 'package:staffhub_mobile/features/helpdesk/ui/ticket_chips.dart';
import 'package:staffhub_mobile/l10n/gen/app_localizations.dart';

const _searchDebounce = Duration(milliseconds: 300);

/// Whether the signed-in person works the queue: admins and the owner.
final Provider<bool> worksQueueProvider = Provider.autoDispose<bool>((ref) {
  final auth = ref.watch(authControllerProvider);
  final role = auth is AuthSignedIn ? auth.session.user.role : null;
  return role == UserRole.admin || role == UserRole.owner;
});

/// This person's helpdesk tickets, and for admins the whole queue.
class HelpdeskScreen extends ConsumerWidget {
  const new({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final l10n = AppLocalizations.of(context);
    final worksQueue = ref.watch(worksQueueProvider);
    final view = worksQueue
        ? ref.watch(helpdeskViewProvider)
        : HelpdeskView.mine;
    return Scaffold(
      floatingActionButton: FloatingActionButton.extended(
        onPressed: () => unawaited(context.push(Routes.newTicket)),
        icon: const Icon(Icons.add),
        label: Text(l10n.helpdeskNewTicket),
      ),
      body: switch (view) {
        HelpdeskView.mine => _MyTickets(worksQueue: worksQueue),
        HelpdeskView.queue => const _Queue(),
      },
    );
  }
}

class _ViewSwitch extends ConsumerWidget {
  const new();

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final l10n = AppLocalizations.of(context);
    return SegmentedButton<HelpdeskView>(
      segments: [
        ButtonSegment(
          value: HelpdeskView.mine,
          label: Text(l10n.helpdeskYourTickets),
        ),
        ButtonSegment(
          value: HelpdeskView.queue,
          label: Text(l10n.helpdeskQueue),
        ),
      ],
      selected: {ref.watch(helpdeskViewProvider)},
      onSelectionChanged: (choice) =>
          ref.read(helpdeskViewProvider.notifier).view = choice.single,
    );
  }
}

/// The list part every Helpdesk view shares.
class _TicketList extends StatelessWidget {
  const new({
    required this.header,
    required this.value,
    required this.onRetry,
    required this.empty,
    required this.onRefresh,
    required this.onLoadMore,
    this.showAssignee = false,
  });

  final Widget header;
  final AsyncValue<PagedList<Ticket>> value;
  final VoidCallback onRetry;
  final String empty;
  final Future<void> Function() onRefresh;
  final Future<void> Function() onLoadMore;
  final bool showAssignee;

  @override
  Widget build(BuildContext context) => HeaderedList<PagedList<Ticket>>(
    header: header,
    value: value,
    onRetry: onRetry,
    isEmpty: (tickets) => tickets.items.isEmpty,
    empty: Padding(
      padding: EdgeInsets.all(context.tokens.spacePanel),
      child: Text(empty, textAlign: TextAlign.center),
    ),
    onRefresh: onRefresh,
    onNearEnd: () => unawaited(onLoadMore()),
    itemCount: (tickets) => tickets.items.length + 1,
    itemBuilder: (context, tickets, index) => index < tickets.items.length
        ? TicketTile(tickets.items[index], showAssignee: showAssignee)
        : _Footer(tickets: tickets, onLoadMore: onLoadMore),
  );
}

class _MyTickets extends ConsumerWidget {
  const new({required this.worksQueue});

  final bool worksQueue;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final l10n = AppLocalizations.of(context);
    final status = ref.watch(ticketFilterProvider);
    final provider = myTicketsProvider(status);
    final gutter = context.tokens.gutterNarrow;
    return _TicketList(
      header: Padding(
        padding: EdgeInsetsDirectional.fromSTEB(gutter, gutter, gutter, 8),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            if (worksQueue)
              const _ViewSwitch()
            else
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
      ),
      value: ref.watch(provider),
      onRetry: () => ref.invalidate(provider),
      empty: status == null ? l10n.helpdeskEmpty : l10n.helpdeskEmptyFiltered,
      onRefresh: () => ref.read(provider.notifier).refresh(),
      onLoadMore: () => ref.read(provider.notifier).loadMore(),
    );
  }
}

class _Queue extends ConsumerWidget {
  const new();

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final l10n = AppLocalizations.of(context);
    final provider = queueProvider(ref.watch(queueFilterProvider));
    return _TicketList(
      header: const _QueueHeader(),
      value: ref.watch(provider),
      onRetry: () => ref.invalidate(provider),
      empty: l10n.queueEmpty,
      onRefresh: () => ref.read(provider.notifier).refresh(),
      onLoadMore: () => ref.read(provider.notifier).loadMore(),
      showAssignee: true,
    );
  }
}

class _QueueHeader extends ConsumerStatefulWidget {
  const new();

  @override
  ConsumerState<_QueueHeader> createState() => _QueueHeaderState();
}

class _QueueHeaderState extends ConsumerState<_QueueHeader> {
  late final _search = TextEditingController(
    text: ref.read(queueFilterProvider).search,
  );
  Timer? _debounce;

  @override
  void dispose() {
    _debounce?.cancel();
    _search.dispose();
    super.dispose();
  }

  void _searchChanged(String text) {
    _debounce?.cancel();
    _debounce = Timer(
      _searchDebounce,
      () => ref.read(queueFilterProvider.notifier).setSearch(text),
    );
  }

  @override
  Widget build(BuildContext context) {
    final l10n = AppLocalizations.of(context);
    final filter = ref.watch(queueFilterProvider);
    final notifier = ref.read(queueFilterProvider.notifier);
    final gutter = context.tokens.gutterNarrow;
    return Padding(
      padding: EdgeInsetsDirectional.fromSTEB(gutter, gutter, gutter, 8),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          const _ViewSwitch(),
          const SizedBox(height: 12),
          TextField(
            controller: _search,
            maxLength: maxSearchLength,
            textInputAction: TextInputAction.search,
            decoration: InputDecoration(
              labelText: l10n.queueSearch,
              prefixIcon: const Icon(Icons.search),
              counterText: '',
            ),
            onChanged: _searchChanged,
          ),
          const SizedBox(height: 8),
          Wrap(
            spacing: 8,
            runSpacing: 8,
            crossAxisAlignment: WrapCrossAlignment.center,
            children: [
              DropdownButton<TicketStatus?>(
                value: filter.status,
                hint: Text(l10n.queueAnyStatus),
                items: [
                  DropdownMenuItem(child: Text(l10n.queueAnyStatus)),
                  for (final status in TicketStatus.values)
                    DropdownMenuItem(
                      value: status,
                      child: Text(ticketStatusLabel(status, l10n)),
                    ),
                ],
                onChanged: notifier.setStatus,
              ),
              DropdownButton<TicketPriority?>(
                value: filter.priority,
                hint: Text(l10n.queueAnyPriority),
                items: [
                  DropdownMenuItem(child: Text(l10n.queueAnyPriority)),
                  for (final priority in TicketPriority.values)
                    DropdownMenuItem(
                      value: priority,
                      child: Text(ticketPriorityLabel(priority, l10n)),
                    ),
                ],
                onChanged: notifier.setPriority,
              ),
              FilterChip(
                label: Text(l10n.queueUnassignedOnly),
                selected: filter.unassignedOnly,
                onSelected: (value) => notifier.setUnassignedOnly(value: value),
              ),
              FilterChip(
                label: Text(l10n.queueOverdueOnly),
                selected: filter.overdueOnly,
                onSelected: (value) => notifier.setOverdueOnly(value: value),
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
  const new(this.ticket, {this.showAssignee = false, super.key});

  final Ticket ticket;

  /// Whether to say who handles it (the queue).
  final bool showAssignee;

  @override
  Widget build(BuildContext context) {
    final l10n = AppLocalizations.of(context);
    final text = Theme.of(context).textTheme;
    final muted = text.labelMedium?.copyWith(color: context.tokens.inkMuted);
    return ListTile(
      onTap: () => context.push(Routes.ticketPath(ticket.id)),
      title: Text(ticket.subject),
      subtitle: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Text(ticket.reference, style: muted),
          Text(ticket.category.name),
          if (showAssignee)
            Text(switch (ticket.assignee) {
              final assignee? => l10n.queueAssignedTo(assignee.fullName),
              null => l10n.ticketUnassigned,
            }),
          const SizedBox(height: 4),
          TicketChips(ticket),
        ],
      ),
    );
  }
}

class _Footer extends StatelessWidget {
  const new({required this.tickets, required this.onLoadMore});

  final PagedList<Ticket> tickets;
  final Future<void> Function() onLoadMore;

  @override
  Widget build(BuildContext context) {
    final failure = tickets.loadMoreFailure;
    if (failure != null) {
      return ErrorPanel(
        message: failureMessage(failure, AppLocalizations.of(context)),
        onRetry: () => unawaited(onLoadMore()),
      );
    }
    if (!tickets.hasMore) return const SizedBox(height: 96);
    return const Padding(
      padding: EdgeInsets.all(16),
      child: Center(child: CircularProgressIndicator()),
    );
  }
}
