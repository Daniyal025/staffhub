import 'package:flutter/foundation.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:staffhub_mobile/core/api/paged.dart';
import 'package:staffhub_mobile/core/result/failure.dart';
import 'package:staffhub_mobile/core/result/result.dart';
import 'package:staffhub_mobile/features/auth/auth_controller.dart';
import 'package:staffhub_mobile/features/home/data/dashboard_repository.dart';
import 'package:staffhub_mobile/features/home/models/dashboard.dart';
import 'package:staffhub_mobile/features/posts/data/posts_repository.dart';
import 'package:staffhub_mobile/features/posts/models/post.dart';
import 'package:staffhub_mobile/features/posts/post_notifier.dart';

/// Everything Home shows.
@immutable
class HomeView {
  const new({
    required this.dashboard,
    required this.toAcknowledge,
    this.announcementsFailure,
  });

  final Dashboard dashboard;

  /// Announcements this person still has to acknowledge; empty when
  /// [announcementsFailure] is set.
  final List<PostSummary> toAcknowledge;

  /// Why the announcements could not be loaded, if they could not.
  final Failure? announcementsFailure;
}

/// Loads Home: the dashboard and the announcements awaiting acknowledgement.
class HomeNotifier extends AsyncNotifier<HomeView> {
  @override
  Future<HomeView> build() async {
    ref
      ..watch(sessionKeyProvider)
      ..watch(acknowledgementsProvider);
    final (dashboard, feed) = await (
      ref.read(dashboardRepositoryProvider).fetch(),
      ref.read(postsRepositoryProvider).feed(kind: PostKind.announcement),
    ).wait;
    return _view(switch (dashboard) {
      Ok(:final value) => value,
      Err(:final failure) => throw failure,
    }, feed);
  }

  /// Loads the announcements again, leaving the rest of Home as it is.
  Future<void> retryAnnouncements() async {
    final feed = await ref
        .read(postsRepositoryProvider)
        .feed(kind: PostKind.announcement);
    if (!ref.mounted) return;
    final current = state.value;
    if (current != null) state = AsyncData(_view(current.dashboard, feed));
  }

  // One failed section must not hide the others.
  HomeView _view(
    Dashboard dashboard,
    Result<Paged<PostSummary>, Failure> feed,
  ) => switch (feed) {
    Ok(:final value) => HomeView(
      dashboard: dashboard,
      toAcknowledge: [
        for (final post in value.items)
          if (post.awaitsAcknowledgement) post,
      ],
    ),
    Err(:final failure) => HomeView(
      dashboard: dashboard,
      toAcknowledge: const [],
      announcementsFailure: failure,
    ),
  };

  /// Loads everything again; completes when it has.
  Future<void> refresh() async {
    ref.invalidateSelf();
    await future;
  }
}

final AsyncNotifierProvider<HomeNotifier, HomeView> homeNotifierProvider =
    AsyncNotifierProvider.autoDispose<HomeNotifier, HomeView>(HomeNotifier.new);
