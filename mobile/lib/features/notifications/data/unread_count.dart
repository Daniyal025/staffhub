import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:staffhub_mobile/core/result/result.dart';
import 'package:staffhub_mobile/features/auth/auth_controller.dart';
import 'package:staffhub_mobile/features/notifications/data/notifications_repository.dart';

/// How many notifications this person has not read.
final FutureProvider<int> unreadCountProvider = FutureProvider.autoDispose<int>(
  (ref) async {
    ref.watch(sessionKeyProvider);
    final result = await ref
        .read(notificationsRepositoryProvider)
        .unreadCount();
    return switch (result) {
      Ok(:final value) => value,
      Err(:final failure) => throw failure,
    };
  },
);
