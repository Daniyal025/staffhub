import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:staffhub_mobile/core/api/api_providers.dart';
import 'package:staffhub_mobile/core/api/failure_from_error.dart';
import 'package:staffhub_mobile/core/result/result.dart';
import 'package:staffhub_mobile/features/auth/auth_controller.dart';

/// How many notifications this person has not read.
final FutureProvider<int> unreadCountProvider = FutureProvider.autoDispose<int>(
  (ref) async {
    ref.watch(sessionKeyProvider);
    final dio = ref.watch(apiDioProvider);
    final result = await guard(() async {
      final response = await dio.get<Map<String, Object?>>(
        '/api/v1/notifications/unread-count',
      );
      return response.data!['count']! as int;
    });
    return switch (result) {
      Ok(:final value) => value,
      Err(:final failure) => throw failure,
    };
  },
);
