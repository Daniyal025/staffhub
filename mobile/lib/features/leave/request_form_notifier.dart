import 'dart:async';

import 'package:flutter/foundation.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:staffhub_mobile/core/result/failure.dart';
import 'package:staffhub_mobile/core/result/result.dart';
import 'package:staffhub_mobile/core/state/submit_state.dart';
import 'package:staffhub_mobile/features/leave/data/leave_repository.dart';
import 'package:staffhub_mobile/features/leave/leave_notifier.dart';
import 'package:staffhub_mobile/features/leave/models/leave.dart';

bool _sameDay(DateTime a, DateTime b) =>
    a.year == b.year && a.month == b.month && a.day == b.day;

DateTime _day(DateTime at) => DateTime(at.year, at.month, at.day);

/// Why chosen dates cannot be requested as they are; trying again won't help.
enum RangeProblem {
  /// The API takes a request within one calendar year only.
  crossesYear,

  /// The dates hold only weekends and holidays.
  noWorkingDays,
}

/// What the request-leave form holds.
@immutable
class RequestFormState {
  const new({
    this.leaveTypeId,
    this.start,
    this.end,
    this.halfDay = false,
    this.reason = '',
    this.workingDays,
    this.submit = SubmitState.idle,
  });

  final String? leaveTypeId;
  final DateTime? start;
  final DateTime? end;
  final bool halfDay;
  final String reason;

  /// The count for the chosen dates; null until dates are chosen.
  final AsyncValue<num>? workingDays;
  final SubmitState submit;

  /// Whether the dates are one day, the only case a half day is allowed.
  bool get isSingleDay =>
      start != null && end != null && _sameDay(start!, end!);

  /// Why the chosen dates cannot be requested, if they cannot.
  RangeProblem? get rangeProblem => switch (workingDays) {
    AsyncError(error: final RangeProblem problem) => problem,
    AsyncError(error: ApiFailure(code: 'VALIDATION_FAILED')) =>
      RangeProblem.noWorkingDays,
    _ => null,
  };

  /// Whether the form has what it needs and is not already sending.
  bool get canSubmit =>
      leaveTypeId != null &&
      start != null &&
      end != null &&
      rangeProblem == null &&
      !submit.submitting;

  RequestFormState copyWith({
    String? leaveTypeId,
    DateTime? start,
    DateTime? end,
    bool? halfDay,
    String? reason,
    AsyncValue<num>? workingDays,
    SubmitState? submit,
  }) => RequestFormState(
    leaveTypeId: leaveTypeId ?? this.leaveTypeId,
    start: start ?? this.start,
    end: end ?? this.end,
    halfDay: halfDay ?? this.halfDay,
    reason: reason ?? this.reason,
    workingDays: workingDays ?? this.workingDays,
    submit: submit ?? this.submit,
  );
}

/// The request-leave form: its fields, the live working-day count, and the
/// one submit.
class RequestFormNotifier extends Notifier<RequestFormState> {
  // Each count is numbered; an answer that is not the latest is dropped.
  int _count = 0;

  @override
  RequestFormState build() => const RequestFormState();

  void setType(String id) => state = state.copyWith(leaveTypeId: id);

  /// Chooses the dates; a range of more than one day turns half day off.
  void setRange(DateTime start, DateTime end) {
    final single = _sameDay(start, end);
    state = state.copyWith(
      start: _day(start),
      end: _day(end),
      halfDay: single && state.halfDay,
    );
    _recount();
  }

  /// Turns half day on or off; only a single day may be a half day.
  void setHalfDay(bool value) {
    if (value == state.halfDay || (value && !state.isSingleDay)) return;
    state = state.copyWith(halfDay: value);
    _recount();
  }

  void setReason(String value) => state = state.copyWith(reason: value);

  /// Counts the working days again, after a failed count.
  void recount() => _recount();

  void _recount() {
    final start = state.start;
    final end = state.end;
    if (start == null || end == null) return;
    final ticket = ++_count;
    if (start.year != end.year) {
      state = state.copyWith(
        workingDays: const AsyncError(
          RangeProblem.crossesYear,
          StackTrace.empty,
        ),
      );
      return;
    }
    state = state.copyWith(workingDays: const AsyncLoading());
    unawaited(() async {
      final result = await ref
          .read(leaveRepositoryProvider)
          .workingDays(start: start, end: end, halfDay: state.halfDay);
      if (!ref.mounted || ticket != _count) return;
      state = state.copyWith(
        workingDays: switch (result) {
          Ok(:final value) => AsyncData(value),
          Err(:final failure) => AsyncError(failure, StackTrace.current),
        },
      );
    }());
  }

  /// Sends the request once; answers with it, or null when it was not sent.
  Future<LeaveRequest?> submit() async {
    final form = state;
    if (!form.canSubmit) return null;
    state = form.copyWith(submit: SubmitState.sending);
    final result = await ref
        .read(leaveRepositoryProvider)
        .submit(
          leaveTypeId: form.leaveTypeId!,
          start: form.start!,
          end: form.end!,
          halfDay: form.halfDay,
          reason: form.reason,
        );
    if (!ref.mounted) return null;
    switch (result) {
      case Ok(:final value):
        state = state.copyWith(submit: SubmitState.sent);
        ref.read(leaveChangesProvider.notifier).bump();
        return value;
      case Err(:final failure):
        state = state.copyWith(submit: SubmitState(failure: failure));
        return null;
    }
  }
}

final NotifierProvider<RequestFormNotifier, RequestFormState>
requestFormProvider =
    NotifierProvider.autoDispose<RequestFormNotifier, RequestFormState>(
      RequestFormNotifier.new,
    );

/// The leave types to choose from.
final FutureProvider<List<LeaveTypeRef>> leaveTypesProvider =
    FutureProvider.autoDispose<List<LeaveTypeRef>>((ref) async {
      return switch (await ref.read(leaveRepositoryProvider).types()) {
        Ok(:final value) => value,
        Err(:final Failure failure) => throw failure,
      };
    });
