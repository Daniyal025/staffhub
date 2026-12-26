import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:staffhub_mobile/core/api/paged.dart';
import 'package:staffhub_mobile/core/result/failure.dart';
import 'package:staffhub_mobile/core/result/result.dart';
import 'package:staffhub_mobile/core/state/paged_list.dart';
import 'package:staffhub_mobile/features/auth/auth_controller.dart';
import 'package:staffhub_mobile/features/home/home_notifier.dart';
import 'package:staffhub_mobile/features/leave/data/leave_repository.dart';
import 'package:staffhub_mobile/features/leave/leave_notifier.dart';
import 'package:staffhub_mobile/features/leave/models/leave.dart';

/// What a decider does with a request.
enum Decision { approve, reject }

/// Sends [decision] on request [id] through [leave].
Future<Result<LeaveRequest, Failure>> sendDecision(
  LeaveRepository leave,
  String id,
  Decision decision,
  String? note,
) => switch (decision) {
  Decision.approve => leave.approve(id, note: note),
  Decision.reject => leave.reject(id, note: note ?? ''),
};

/// How many requests wait for this person's decision; 0 while Home is
/// loading or could not load.
final Provider<int> pendingApprovalsProvider = Provider.autoDispose<int>(
  (ref) =>
      ref.watch(homeNotifierProvider).value?.dashboard.pendingApprovals ?? 0,
);

/// The requests waiting for this person's decision, page by page.
class ApprovalsNotifier extends PagedNotifier<LeaveRequest> {
  // One decision per request at a time: a second tap shares the first.
  final _deciding = <String, Future<Failure?>>{};

  @override
  Future<PagedList<LeaveRequest>> build() {
    ref.watch(sessionKeyProvider);
    return loadFirst();
  }

  @override
  Future<Result<Paged<LeaveRequest>, Failure>> fetchPage(int page) =>
      ref.read(leaveRepositoryProvider).approvals(page: page);

  /// Approves or rejects request [id]; answers with why it failed, or null.
  /// A request someone else already decided leaves the list as well.
  Future<Failure?> decide(String id, Decision decision, String? note) =>
      _deciding[id] ??= _decide(id, decision, note).whenComplete(
        // Not remove(id): it hands back this very future, and whenComplete
        // would then wait on it, forever.
        () => _deciding.removeWhere((key, _) => key == id),
      );

  Future<Failure?> _decide(String id, Decision decision, String? note) async {
    final result = await sendDecision(
      ref.read(leaveRepositoryProvider),
      id,
      decision,
      note,
    );
    if (!ref.mounted) return null;
    final failure = switch (result) {
      Ok() => null,
      Err(:final failure) => failure,
    };
    final gone = switch (failure) {
      null => true,
      ApiFailure(code: 'LEAVE_INVALID_TRANSITION') => true,
      _ => false,
    };
    if (gone) {
      if (state.value case final current?) {
        state = AsyncData(current.without((request) => request.id == id));
      }
      ref.read(leaveChangesProvider.notifier).bump();
      ref.invalidate(homeNotifierProvider);
    }
    return failure;
  }
}

final AsyncNotifierProvider<ApprovalsNotifier, PagedList<LeaveRequest>>
approvalsProvider =
    AsyncNotifierProvider.autoDispose<
      ApprovalsNotifier,
      PagedList<LeaveRequest>
    >(ApprovalsNotifier.new);
