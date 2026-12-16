import 'package:dio/dio.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:staffhub_mobile/core/api/api_providers.dart';
import 'package:staffhub_mobile/core/api/failure_from_error.dart';
import 'package:staffhub_mobile/core/result/failure.dart';
import 'package:staffhub_mobile/core/result/result.dart';
import 'package:staffhub_mobile/features/home/models/dashboard.dart';

/// Reads the signed-in person's dashboard.
class DashboardRepository {
  const new(this._dio);

  final Dio _dio;

  /// Leave balances, ticket counts, pinned posts and upcoming holidays.
  Future<Result<Dashboard, Failure>> fetch() => guard(() async {
    final response = await _dio.get<Map<String, Object?>>('/api/v1/dashboard');
    return Dashboard.fromJson(response.data!);
  });
}

final dashboardRepositoryProvider = Provider<DashboardRepository>(
  (ref) => DashboardRepository(ref.watch(apiDioProvider)),
);
