import 'package:flutter/foundation.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_riverpod/misc.dart' show AsyncNotifierProviderFamily;
import 'package:staffhub_mobile/core/api/paged.dart';
import 'package:staffhub_mobile/core/result/failure.dart';
import 'package:staffhub_mobile/core/result/result.dart';
import 'package:staffhub_mobile/core/state/paged_list.dart';
import 'package:staffhub_mobile/features/auth/auth_controller.dart';
import 'package:staffhub_mobile/features/helpdesk/data/helpdesk_repository.dart';
import 'package:staffhub_mobile/features/helpdesk/models/ticket.dart';
import 'package:staffhub_mobile/features/helpdesk/tickets_notifier.dart';

/// Which list the Helpdesk tab shows an admin.
enum HelpdeskView { mine, queue }

/// The Helpdesk tab's list: this person's own tickets, or (admins) the queue.
class HelpdeskViewNotifier extends Notifier<HelpdeskView> {
  @override
  HelpdeskView build() => HelpdeskView.mine;

  // ignore: avoid_setters_without_getters, the state is the getter.
  set view(HelpdeskView value) => state = value;
}

final NotifierProvider<HelpdeskViewNotifier, HelpdeskView>
helpdeskViewProvider = NotifierProvider<HelpdeskViewNotifier, HelpdeskView>(
  HelpdeskViewNotifier.new,
);

/// What the queue is narrowed to.
@immutable
class QueueFilter {
  const new({
    this.status,
    this.priority,
    this.unassignedOnly = false,
    this.overdueOnly = false,
    this.search = '',
  });

  final TicketStatus? status;
  final TicketPriority? priority;
  final bool unassignedOnly;
  final bool overdueOnly;
  final String search;

  @override
  bool operator ==(Object other) =>
      other is QueueFilter &&
      other.status == status &&
      other.priority == priority &&
      other.unassignedOnly == unassignedOnly &&
      other.overdueOnly == overdueOnly &&
      other.search == search;

  @override
  int get hashCode =>
      Object.hash(status, priority, unassignedOnly, overdueOnly, search);
}

/// The queue's filter, changed one field at a time.
class QueueFilterNotifier extends Notifier<QueueFilter> {
  @override
  QueueFilter build() => const QueueFilter();

  QueueFilter _with({
    Object? status = _keep,
    Object? priority = _keep,
    bool? unassignedOnly,
    bool? overdueOnly,
    String? search,
  }) => QueueFilter(
    status: status == _keep ? state.status : status as TicketStatus?,
    priority: priority == _keep ? state.priority : priority as TicketPriority?,
    unassignedOnly: unassignedOnly ?? state.unassignedOnly,
    overdueOnly: overdueOnly ?? state.overdueOnly,
    search: search ?? state.search,
  );

  void setStatus(TicketStatus? value) => state = _with(status: value);

  void setPriority(TicketPriority? value) => state = _with(priority: value);

  void setUnassignedOnly({required bool value}) =>
      state = _with(unassignedOnly: value);

  void setOverdueOnly({required bool value}) =>
      state = _with(overdueOnly: value);

  void setSearch(String value) => state = _with(search: value.trim());
}

const Object _keep = Object();

final NotifierProvider<QueueFilterNotifier, QueueFilter> queueFilterProvider =
    NotifierProvider<QueueFilterNotifier, QueueFilter>(QueueFilterNotifier.new);

/// Every ticket in the organisation that [filter] lets through, page by page.
class QueueNotifier extends PagedNotifier<Ticket> {
  new(this.filter);

  final QueueFilter filter;

  @override
  Future<PagedList<Ticket>> build() {
    ref
      ..watch(sessionKeyProvider)
      ..watch(ticketChangesProvider);
    return loadFirst();
  }

  @override
  Future<Result<Paged<Ticket>, Failure>> fetchPage(int page) => ref
      .read(helpdeskRepositoryProvider)
      .queue(
        status: filter.status,
        priority: filter.priority,
        unassigned: filter.unassignedOnly ? true : null,
        overdue: filter.overdueOnly ? true : null,
        q: filter.search.isEmpty ? null : filter.search,
        page: page,
      );
}

final AsyncNotifierProviderFamily<QueueNotifier, PagedList<Ticket>, QueueFilter>
queueProvider = AsyncNotifierProvider.autoDispose
    .family<QueueNotifier, PagedList<Ticket>, QueueFilter>(QueueNotifier.new);
