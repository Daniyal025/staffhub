import 'package:dio/dio.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:staffhub_mobile/core/api/api_providers.dart';
import 'package:staffhub_mobile/core/api/failure_from_error.dart';
import 'package:staffhub_mobile/core/api/paged.dart';
import 'package:staffhub_mobile/core/json.dart';
import 'package:staffhub_mobile/core/result/failure.dart';
import 'package:staffhub_mobile/core/result/result.dart';
import 'package:staffhub_mobile/features/notifications/models/app_notification.dart';

/// How many notifications one page holds.
const notificationsPageSize = 20;

/// Reads and marks this person's notifications.
class NotificationsRepository {
  const new(this._dio);

  final Dio _dio;

  /// One page, newest first.
  Future<Result<Paged<AppNotification>, Failure>> list({
    bool unreadOnly = false,
    int page = 1,
  }) => guard(() async {
    final response = await _dio.get<Json>(
      '/api/v1/notifications',
      queryParameters: {
        'page': page,
        'pageSize': notificationsPageSize,
        if (unreadOnly) 'unread': 'true',
      },
    );
    return Paged.fromJson(response.data!, AppNotification.fromJson);
  });

  /// How many are unread.
  Future<Result<int, Failure>> unreadCount() => guard(() async {
    final response = await _dio.get<Json>('/api/v1/notifications/unread-count');
    return response.data!['count']! as int;
  });

  /// Marks one as read.
  Future<Result<void, Failure>> markRead(String id) => guard(
    () => _dio.post<void>(
      '/api/v1/notifications/${Uri.encodeComponent(id)}/read',
    ),
  );

  /// Marks every one as read.
  Future<Result<void, Failure>> markAllRead() =>
      guard(() => _dio.post<void>('/api/v1/notifications/read-all'));
}

final notificationsRepositoryProvider = Provider<NotificationsRepository>(
  (ref) => NotificationsRepository(ref.watch(apiDioProvider)),
);
