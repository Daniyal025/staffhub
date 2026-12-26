import 'package:flutter/foundation.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_riverpod/misc.dart' show AsyncNotifierProviderFamily;
import 'package:staffhub_mobile/core/result/failure.dart';
import 'package:staffhub_mobile/core/result/result.dart';
import 'package:staffhub_mobile/core/state/submit_state.dart';
import 'package:staffhub_mobile/features/auth/auth_controller.dart';
import 'package:staffhub_mobile/features/home/home_notifier.dart';
import 'package:staffhub_mobile/features/leave/approvals_notifier.dart';
import 'package:staffhub_mobile/features/leave/data/leave_repository.dart';
import 'package:staffhub_mobile/features/leave/leave_notifier.dart';
import 'package:staffhub_mobile/features/leave/models/leave.dart';

/// One leave request, and whether an action on it is being sent.
@immutable
class LeaveRequestView {
  const new({required this.request, this.action = SubmitState.idle});

  final LeaveRequest request;
  final SubmitState action;
}

/// One leave request, with the actions this person may take on it.
class LeaveRequestNotifier extends AsyncNotifier<LeaveRequestView> {
  new(this.id);

  final String id;

  @override
  Future<LeaveRequestView> build() async {
    ref.watch(sessionKeyProvider);
    return switch (await ref.read(leaveRepositoryProvider).request(id)) {
      Ok(:final value) => LeaveRequestView(request: value),
      Err(:final failure) => throw failure,
    };
  }

  /// Cancels the request. Does nothing while an action is being sent.
  /// Answers with why it failed, or null.
  Future<Failure?> cancel() =>
      _act(() => ref.read(leaveRepositoryProvider).cancel(id));

  /// Approves or rejects the request. Does nothing while an action is
  /// being sent. Answers with why it failed, or null.
  Future<Failure?> decide(Decision decision, String? note) => _act(
    () => sendDecision(ref.read(leaveRepositoryProvider), id, decision, note),
  );

  /// Sends [send] once at a time, and takes the request it answers with.
  Future<Failure?> _act(
    Future<Result<LeaveRequest, Failure>> Function() send,
  ) async {
    final current = state.value;
    if (current == null || current.action.submitting) return null;
    state = AsyncData(
      LeaveRequestView(request: current.request, action: SubmitState.sending),
    );
    final result = await send();
    if (!ref.mounted) return null;
    switch (result) {
      case Ok(:final value):
        state = AsyncData(LeaveRequestView(request: value));
        ref
          ..invalidate(leaveBalancesProvider)
          ..invalidate(myLeaveRequestsProvider)
          ..invalidate(approvalsProvider)
          ..invalidate(homeNotifierProvider);
        return null;
      case Err(:final failure):
        state = AsyncData(LeaveRequestView(request: current.request));
        // Someone else moved it first: show it as it now stands.
        if (failure case ApiFailure(code: 'LEAVE_INVALID_TRANSITION')) {
          if (await ref.read(leaveRepositoryProvider).request(id)
              case Ok(:final value) when ref.mounted) {
            state = AsyncData(LeaveRequestView(request: value));
          }
        }
        return failure;
    }
  }
}

final AsyncNotifierProviderFamily<
  LeaveRequestNotifier,
  LeaveRequestView,
  String
>
leaveRequestProvider = AsyncNotifierProvider.autoDispose
    .family<LeaveRequestNotifier, LeaveRequestView, String>(
      LeaveRequestNotifier.new,
    );
