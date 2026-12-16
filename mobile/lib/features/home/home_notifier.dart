import 'package:flutter/foundation.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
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
  const new({required this.dashboard, required this.toAcknowledge});

  final Dashboard dashboard;

  /// Announcements this person still has to acknowledge.
  final List<PostSummary> toAcknowledge;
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
    return HomeView(
      dashboard: switch (dashboard) {
        Ok(:final value) => value,
        Err(:final failure) => throw failure,
      },
      toAcknowledge: switch (feed) {
        Ok(:final value) => [
          for (final post in value.items)
            if (post.awaitsAcknowledgement) post,
        ],
        Err(:final failure) => throw failure,
      },
    );
  }

  /// Loads everything again; completes when it has.
  Future<void> refresh() async {
    ref.invalidateSelf();
    await future;
  }
}

final AsyncNotifierProvider<HomeNotifier, HomeView> homeNotifierProvider =
    AsyncNotifierProvider.autoDispose<HomeNotifier, HomeView>(HomeNotifier.new);
