import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_riverpod/misc.dart' show AsyncNotifierProviderFamily;
import 'package:staffhub_mobile/core/api/paged.dart';
import 'package:staffhub_mobile/core/result/failure.dart';
import 'package:staffhub_mobile/core/result/result.dart';
import 'package:staffhub_mobile/core/state/paged_list.dart';
import 'package:staffhub_mobile/features/auth/auth_controller.dart';
import 'package:staffhub_mobile/features/helpdesk/data/helpdesk_repository.dart';
import 'package:staffhub_mobile/features/helpdesk/models/ticket.dart';

/// Counts changes to this person's tickets; the lists reload on each.
class TicketChanges extends Notifier<int> {
  @override
  int build() => 0;

  /// Says a ticket changed: raised, commented on, reopened, closed or rated.
  void bump() => state++;
}

final NotifierProvider<TicketChanges, int> ticketChangesProvider =
    NotifierProvider<TicketChanges, int>(TicketChanges.new);

/// Which of this person's tickets the Helpdesk tab lists; null for all.
class TicketFilterNotifier extends Notifier<TicketStatus?> {
  @override
  TicketStatus? build() => null;

  // ignore: avoid_setters_without_getters, the state is the getter.
  set status(TicketStatus? value) => state = value;
}

final NotifierProvider<TicketFilterNotifier, TicketStatus?>
ticketFilterProvider =
    NotifierProvider.autoDispose<TicketFilterNotifier, TicketStatus?>(
      TicketFilterNotifier.new,
    );

/// This person's own tickets with one status (all when null), page by page.
class MyTicketsNotifier extends PagedNotifier<Ticket> {
  new(this.status);

  final TicketStatus? status;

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
      .myTickets(status: status, page: page);
}

final AsyncNotifierProviderFamily<
  MyTicketsNotifier,
  PagedList<Ticket>,
  TicketStatus?
>
myTicketsProvider = AsyncNotifierProvider.autoDispose
    .family<MyTicketsNotifier, PagedList<Ticket>, TicketStatus?>(
      MyTicketsNotifier.new,
    );
