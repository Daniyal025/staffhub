import 'package:flutter/foundation.dart';

/// Why a call to the API did not succeed. Carries a stable code, never a
/// sentence: the UI turns it into words with `failureMessage`.
///
/// It implements [Exception] so an async provider can throw it and the UI
/// can read it back from `AsyncError`.
@immutable
sealed class Failure implements Exception {
  const new();
}

/// No answer: offline, a timeout or a refused connection.
final class NetworkFailure extends Failure {
  const new();

  @override
  bool operator ==(Object other) => other is NetworkFailure;

  @override
  int get hashCode => (NetworkFailure).hashCode;

  @override
  String toString() => 'NetworkFailure()';
}

/// The API answered with a problem body.
final class ApiFailure extends Failure {
  const new({
    required this.status,
    required this.code,
    this.detail,
    this.fieldErrors = const [],
  });

  final int status;
  final String code;
  final String? detail;
  final List<FieldError> fieldErrors;

  @override
  bool operator ==(Object other) =>
      other is ApiFailure &&
      other.status == status &&
      other.code == code &&
      other.detail == detail &&
      listEquals(other.fieldErrors, fieldErrors);

  @override
  int get hashCode =>
      Object.hash(status, code, detail, Object.hashAll(fieldErrors));

  @override
  String toString() => 'ApiFailure($status, $code)';
}

/// Anything else: an unreadable answer or a programming error.
final class UnexpectedFailure extends Failure {
  const new(this.cause);

  final Object cause;

  @override
  String toString() => 'UnexpectedFailure($cause)';
}

/// One field the API refused, with the API's own words.
@immutable
class FieldError {
  const new({required this.path, required this.message});

  final String path;
  final String message;

  @override
  bool operator ==(Object other) =>
      other is FieldError && other.path == path && other.message == message;

  @override
  int get hashCode => Object.hash(path, message);
}
