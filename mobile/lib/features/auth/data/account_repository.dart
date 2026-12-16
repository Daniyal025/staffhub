import 'package:dio/dio.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:staffhub_mobile/core/api/api_providers.dart';
import 'package:staffhub_mobile/core/api/failure_from_error.dart';
import 'package:staffhub_mobile/core/result/failure.dart';
import 'package:staffhub_mobile/core/result/result.dart';

/// Signed-in account actions.
class AccountRepository {
  const new(this._dio);

  final Dio _dio;

  /// Ends every session of this person, on every device.
  Future<Result<void, Failure>> signOutEverywhere() =>
      guard(() => _dio.post<void>('/api/v1/auth/logout-all'));

  /// Deletes this person's account; [password] confirms it is them.
  Future<Result<void, Failure>> deleteAccount(String password) => guard(
    () => _dio.delete<void>('/api/v1/me', data: {'password': password}),
  );
}

final accountRepositoryProvider = Provider<AccountRepository>(
  (ref) => AccountRepository(ref.watch(apiDioProvider)),
);
