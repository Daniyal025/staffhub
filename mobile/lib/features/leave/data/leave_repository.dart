import 'package:dio/dio.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:staffhub_mobile/core/api/api_providers.dart';
import 'package:staffhub_mobile/core/api/failure_from_error.dart';
import 'package:staffhub_mobile/core/api/paged.dart';
import 'package:staffhub_mobile/core/formatting/calendar_date.dart';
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

  /// The leave types this organisation offers.
  Future<Result<List<LeaveTypeRef>, Failure>> types() => guard(() async {
    final response = await _dio.get<Map<String, Object?>>(
      '/api/v1/leave/types',
    );
    return [
      for (final item in response.data!['items']! as List<Object?>)
        LeaveTypeRef.fromJson(item! as Map<String, Object?>),
    ];
  });

  /// How many working days [start] to [end] would take.
  Future<Result<num, Failure>> workingDays({
    required DateTime start,
    required DateTime end,
    bool halfDay = false,
  }) => guard(() async {
    final response = await _dio.get<Map<String, Object?>>(
      '/api/v1/leave/working-days',
      queryParameters: {
        'startDate': calendarDate(start),
        'endDate': calendarDate(end),
        'halfDay': '$halfDay',
      },
    );
    return response.data!['workingDays']! as num;
  });

  /// Sends a request for leave; answers with it, pending.
  Future<Result<LeaveRequest, Failure>> submit({
    required String leaveTypeId,
    required DateTime start,
    required DateTime end,
    bool halfDay = false,
    String? reason,
  }) => guard(() async {
    final trimmed = reason?.trim() ?? '';
    final response = await _dio.post<Map<String, Object?>>(
      '/api/v1/leave/requests',
      data: {
        'leaveTypeId': leaveTypeId,
        'startDate': calendarDate(start),
        'endDate': calendarDate(end),
        'halfDay': halfDay,
        if (trimmed.isNotEmpty) 'reason': trimmed,
      },
    );
    return LeaveRequest.fromJson(response.data!);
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

  /// One page of the requests waiting for this person's decision.
  Future<Result<Paged<LeaveRequest>, Failure>> approvals({int page = 1}) =>
      guard(() async {
        final response = await _dio.get<Map<String, Object?>>(
          '/api/v1/leave/approvals',
          queryParameters: {'page': page, 'pageSize': leavePageSize},
        );
        return Paged.fromJson(response.data!, LeaveRequest.fromJson);
      });

  /// Approves a request, with an optional note for the requester.
  Future<Result<LeaveRequest, Failure>> approve(String id, {String? note}) =>
      guard(() async {
        final trimmed = note?.trim() ?? '';
        final response = await _dio.post<Map<String, Object?>>(
          '${_request(id)}/approve',
          data: trimmed.isEmpty ? null : {'note': trimmed},
        );
        return LeaveRequest.fromJson(response.data!);
      });

  /// Rejects a request; [note] tells the requester why.
  Future<Result<LeaveRequest, Failure>> reject(
    String id, {
    required String note,
  }) => guard(() async {
    final response = await _dio.post<Map<String, Object?>>(
      '${_request(id)}/reject',
      data: {'note': note.trim()},
    );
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
