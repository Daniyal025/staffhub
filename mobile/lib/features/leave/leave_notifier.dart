import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_riverpod/misc.dart' show AsyncNotifierProviderFamily;
import 'package:staffhub_mobile/core/api/paged.dart';
import 'package:staffhub_mobile/core/result/failure.dart';
import 'package:staffhub_mobile/core/result/result.dart';
import 'package:staffhub_mobile/core/state/paged_list.dart';
import 'package:staffhub_mobile/features/auth/auth_controller.dart';
import 'package:staffhub_mobile/features/leave/data/leave_repository.dart';
import 'package:staffhub_mobile/features/leave/models/leave.dart';

/// Counts changes to this person's leave; the leave lists reload on each.
class LeaveChanges extends Notifier<int> {
  @override
  int build() => 0;

  /// Says leave changed: a request was sent, cancelled or decided.
  void bump() => state++;
}

final NotifierProvider<LeaveChanges, int> leaveChangesProvider =
    NotifierProvider<LeaveChanges, int>(LeaveChanges.new);

/// This person's balances for this year.
class LeaveBalancesNotifier extends AsyncNotifier<List<LeaveBalance>> {
  @override
  Future<List<LeaveBalance>> build() async {
    ref
      ..watch(sessionKeyProvider)
      ..watch(leaveChangesProvider);
    return switch (await ref.read(leaveRepositoryProvider).balances()) {
      Ok(:final value) => value,
      Err(:final failure) => throw failure,
    };
  }
}

final AsyncNotifierProvider<LeaveBalancesNotifier, List<LeaveBalance>>
leaveBalancesProvider =
    AsyncNotifierProvider.autoDispose<
      LeaveBalancesNotifier,
      List<LeaveBalance>
    >(LeaveBalancesNotifier.new);

/// Which of this person's requests the Leave tab lists; null for all.
class LeaveFilterNotifier extends Notifier<LeaveStatus?> {
  @override
  LeaveStatus? build() => null;

  // ignore: avoid_setters_without_getters, the state is the getter.
  set status(LeaveStatus? value) => state = value;
}

final NotifierProvider<LeaveFilterNotifier, LeaveStatus?> leaveFilterProvider =
    NotifierProvider.autoDispose<LeaveFilterNotifier, LeaveStatus?>(
      LeaveFilterNotifier.new,
    );

/// This person's own requests with one status (all when null), page by page.
class MyLeaveRequestsNotifier extends PagedNotifier<LeaveRequest> {
  new(this.status);

  final LeaveStatus? status;

  @override
  Future<PagedList<LeaveRequest>> build() {
    ref
      ..watch(sessionKeyProvider)
      ..watch(leaveChangesProvider);
    return loadFirst();
  }

  @override
  Future<Result<Paged<LeaveRequest>, Failure>> fetchPage(int page) =>
      ref.read(leaveRepositoryProvider).myRequests(status: status, page: page);
}

final AsyncNotifierProviderFamily<
  MyLeaveRequestsNotifier,
  PagedList<LeaveRequest>,
  LeaveStatus?
>
myLeaveRequestsProvider = AsyncNotifierProvider.autoDispose
    .family<MyLeaveRequestsNotifier, PagedList<LeaveRequest>, LeaveStatus?>(
      MyLeaveRequestsNotifier.new,
    );
