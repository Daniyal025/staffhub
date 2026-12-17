import 'package:flutter/foundation.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_riverpod/misc.dart' show AsyncNotifierProviderFamily;
import 'package:staffhub_mobile/core/clock/clock.dart';
import 'package:staffhub_mobile/core/result/failure.dart';
import 'package:staffhub_mobile/core/result/result.dart';
import 'package:staffhub_mobile/features/auth/auth_controller.dart';
import 'package:staffhub_mobile/features/notifications/data/notifications_repository.dart';
import 'package:staffhub_mobile/features/notifications/data/unread_count.dart';
import 'package:staffhub_mobile/features/notifications/models/app_notification.dart';

/// The notifications loaded so far, and whether more are coming.
@immutable
class NotificationsState {
  const new({
    required this.items,
    required this.total,
    required this.page,
    this.loadingMore = false,
    this.loadMoreFailure,
  });

  final List<AppNotification> items;
  final int total;
  final int page;
  final bool loadingMore;
  final Failure? loadMoreFailure;

  bool get hasMore => items.length < total;

  NotificationsState copyWith({
    List<AppNotification>? items,
    int? total,
    int? page,
    bool? loadingMore,
    Failure? loadMoreFailure,
  }) => NotificationsState(
    items: items ?? this.items,
    total: total ?? this.total,
    page: page ?? this.page,
    loadingMore: loadingMore ?? this.loadingMore,
    loadMoreFailure: loadMoreFailure,
  );
}

/// This person's notifications (all, or unread only), page by page.
class NotificationsNotifier extends AsyncNotifier<NotificationsState> {
  new(this.unreadOnly);

  final bool unreadOnly;

  NotificationsRepository get _repository =>
      ref.read(notificationsRepositoryProvider);

  @override
  Future<NotificationsState> build() async {
    ref.watch(sessionKeyProvider);
    return switch (await _fetch(1)) {
      Ok(:final value) => value,
      Err(:final failure) => throw failure,
    };
  }

  Future<Result<NotificationsState, Failure>> _fetch(int page) async {
    final result = await _repository.list(unreadOnly: unreadOnly, page: page);
    return switch (result) {
      Ok(:final value) => Ok(
        NotificationsState(
          items: value.items,
          total: value.total,
          page: value.page,
        ),
      ),
      Err(:final failure) => Err(failure),
    };
  }

  /// Loads the next page. Does nothing while loading or when all are in.
  Future<void> loadMore() async {
    final current = state.value;
    if (current == null || current.loadingMore || !current.hasMore) return;
    state = AsyncData(current.copyWith(loadingMore: true));
    final result = await _fetch(current.page + 1);
    if (!ref.mounted) return;
    state = AsyncData(switch (result) {
      Ok(:final value) => current.copyWith(
        items: [...current.items, ...value.items],
        total: value.total,
        page: value.page,
      ),
      Err(:final failure) => current.copyWith(loadMoreFailure: failure),
    });
  }

  /// Loads the first page again; completes when it has.
  Future<void> refresh() async {
    ref.invalidateSelf();
    await future;
  }

  void _replace(String id, DateTime? readAt) {
    final current = state.value;
    if (current == null) return;
    state = AsyncData(
      current.copyWith(
        items: [
          for (final item in current.items)
            if (item.id == id) item.withReadAt(readAt) else item,
        ],
      ),
    );
  }

  /// Shows [notification] as read at once, then tells the API; puts it back
  /// when the API refuses. Returns the failure, if any.
  Future<Failure?> markRead(AppNotification notification) async {
    if (!notification.isUnread) return null;
    _replace(notification.id, ref.read(clockProvider).now());
    final result = await _repository.markRead(notification.id);
    if (!ref.mounted) return null;
    switch (result) {
      case Ok():
        ref.invalidate(unreadCountProvider);
        return null;
      case Err(:final failure):
        _replace(notification.id, null);
        return failure;
    }
  }

  /// Marks every notification as read. Returns the failure, if any.
  Future<Failure?> markAllRead() async {
    final result = await _repository.markAllRead();
    if (!ref.mounted) return null;
    switch (result) {
      case Ok():
        final now = ref.read(clockProvider).now();
        final current = state.value;
        if (current != null) {
          state = AsyncData(
            current.copyWith(
              items: [
                for (final item in current.items)
                  if (item.isUnread) item.withReadAt(now) else item,
              ],
            ),
          );
        }
        ref.invalidate(unreadCountProvider);
        return null;
      case Err(:final failure):
        return failure;
    }
  }
}

final AsyncNotifierProviderFamily<
  NotificationsNotifier,
  NotificationsState,
  bool
>
notificationsProvider = AsyncNotifierProvider.autoDispose
    .family<NotificationsNotifier, NotificationsState, bool>(
      NotificationsNotifier.new,
    );

/// Whether the notifications screen shows unread ones only.
class UnreadOnlyNotifier extends Notifier<bool> {
  @override
  bool build() => false;

  // ignore: avoid_setters_without_getters, the state is the getter.
  set unreadOnly(bool value) => state = value;
}

final NotifierProvider<UnreadOnlyNotifier, bool> unreadOnlyProvider =
    NotifierProvider.autoDispose<UnreadOnlyNotifier, bool>(
      UnreadOnlyNotifier.new,
    );
