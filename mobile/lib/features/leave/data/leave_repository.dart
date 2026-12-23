import 'package:dio/dio.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:staffhub_mobile/core/api/api_providers.dart';
import 'package:staffhub_mobile/core/api/failure_from_error.dart';
import 'package:staffhub_mobile/core/api/paged.dart';
import 'package:staffhub_mobile/core/result/failure.dart';
import 'package:staffhub_mobile/core/result/result.dart';
import 'package:staffhub_mobile/features/leave/models/leave.dart';

/// How many leave requests one page holds.
const leavePageSize = 20;

/// Reads and changes this person's leave.
class LeaveRepository {
  const new(this._dio);

  final Dio _dio;

  static String _request(String id) =>
      '/api/v1/leave/requests/${Uri.encodeComponent(id)}';

  /// This person's balances for [year] (this year when null).
  Future<Result<List<LeaveBalance>, Failure>> balances({int? year}) =>
      guard(() async {
        final response = await _dio.get<Map<String, Object?>>(
          '/api/v1/leave/balances',
          queryParameters: {'year': ?year},
        );
        return [
          for (final item in response.data!['items']! as List<Object?>)
            LeaveBalance.fromJson(item! as Map<String, Object?>),
        ];
      });

  /// One page of this person's own requests, newest first.
  Future<Result<Paged<LeaveRequest>, Failure>> myRequests({
    LeaveStatus? status,
    int page = 1,
  }) => guard(() async {
    final response = await _dio.get<Map<String, Object?>>(
      '/api/v1/leave/requests',
      queryParameters: {
        'page': page,
        'pageSize': leavePageSize,
        'status': ?status?.name,
      },
    );
    return Paged.fromJson(response.data!, LeaveRequest.fromJson);
  });

  /// One request this person may see.
  Future<Result<LeaveRequest, Failure>> request(String id) => guard(() async {
    final response = await _dio.get<Map<String, Object?>>(_request(id));
    return LeaveRequest.fromJson(response.data!);
  });

  /// Cancels this person's own request; answers with it as it now stands.
  Future<Result<LeaveRequest, Failure>> cancel(String id) => guard(() async {
    final response = await _dio.post<Map<String, Object?>>(
      '${_request(id)}/cancel',
    );
    return LeaveRequest.fromJson(response.data!);
  });
}

final leaveRepositoryProvider = Provider<LeaveRepository>(
  (ref) => LeaveRepository(ref.watch(apiDioProvider)),
);
