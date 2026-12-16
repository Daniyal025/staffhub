import 'package:flutter/foundation.dart';
import 'package:staffhub_mobile/core/result/failure.dart';

/// The outcome of a call that can fail in an expected way. Switch on it.
@immutable
sealed class Result<T, F extends Failure> {
  const new();
}

final class Ok<T, F extends Failure> extends Result<T, F> {
  const new(this.value);

  final T value;

  @override
  bool operator ==(Object other) => other is Ok<T, F> && other.value == value;

  @override
  int get hashCode => value.hashCode;

  @override
  String toString() => 'Ok($value)';
}

final class Err<T, F extends Failure> extends Result<T, F> {
  const new(this.failure);

  final F failure;

  @override
  bool operator ==(Object other) =>
      other is Err<T, F> && other.failure == failure;

  @override
  int get hashCode => failure.hashCode;

  @override
  String toString() => 'Err($failure)';
}
