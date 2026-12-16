import 'dart:convert';

import 'package:dio/dio.dart';
import 'package:staffhub_mobile/core/result/failure.dart';
import 'package:staffhub_mobile/core/result/result.dart';

/// Turns anything a call threw into a [Failure].
Failure failureFromError(Object error) {
  if (error is Failure) return error;
  if (error is! DioException) return UnexpectedFailure(error);
  switch (error.type) {
    case DioExceptionType.connectionTimeout:
    case DioExceptionType.sendTimeout:
    case DioExceptionType.receiveTimeout:
    case DioExceptionType.connectionError:
      return const NetworkFailure();
    case DioExceptionType.badResponse:
      return _fromResponse(error.response) ?? UnexpectedFailure(error);
    case DioExceptionType.transformTimeout:
    case DioExceptionType.cancel:
    case DioExceptionType.badCertificate:
    case DioExceptionType.unknown:
      return UnexpectedFailure(error);
  }
}

ApiFailure? _fromResponse(Response<Object?>? response) {
  if (response == null) return null;
  final body = _asMap(response.data);
  final code = body?['code'];
  if (body == null || code is! String) return null;
  final detail = body['detail'];
  final errors = body['errors'];
  return ApiFailure(
    status: response.statusCode ?? 0,
    code: code,
    detail: detail is String ? detail : null,
    fieldErrors: [
      if (errors is List)
        for (final e in errors)
          if (e is Map && e['path'] is String && e['message'] is String)
            FieldError(
              path: e['path'] as String,
              message: e['message'] as String,
            ),
    ],
  );
}

Map<String, Object?>? _asMap(Object? data) {
  if (data is Map<String, Object?>) return data;
  if (data is Map) return data.cast<String, Object?>();
  if (data is String && data.trimLeft().startsWith('{')) {
    try {
      return _asMap(jsonDecode(data));
    } on FormatException {
      return null;
    }
  }
  return null;
}

/// Runs [call] and returns its value, or the failure it threw. Never throws.
Future<Result<T, Failure>> guard<T>(Future<T> Function() call) async {
  try {
    return Ok(await call());
  } on Object catch (error) {
    return Err(failureFromError(error));
  }
}
