import 'package:flutter/foundation.dart';
import 'package:staffhub_mobile/core/result/failure.dart';

/// The state of a form that sends one request: idle, sending, sent or failed.
@immutable
class SubmitState {
  const new({this.submitting = false, this.done = false, this.failure});

  static const idle = SubmitState();
  static const sending = SubmitState(submitting: true);
  static const sent = SubmitState(done: true);

  final bool submitting;
  final bool done;
  final Failure? failure;

  @override
  bool operator ==(Object other) =>
      other is SubmitState &&
      other.submitting == submitting &&
      other.done == done &&
      other.failure == failure;

  @override
  int get hashCode => Object.hash(submitting, done, failure);
}
