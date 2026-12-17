import 'package:flutter/foundation.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_riverpod/misc.dart' show AsyncNotifierProviderFamily;
import 'package:staffhub_mobile/core/result/failure.dart';
import 'package:staffhub_mobile/core/result/result.dart';
import 'package:staffhub_mobile/features/auth/auth_controller.dart';
import 'package:staffhub_mobile/features/posts/data/posts_repository.dart';
import 'package:staffhub_mobile/features/posts/models/post.dart';

/// A post on screen, and whether its acknowledgement is being sent.
@immutable
class PostView {
  const new({required this.detail, this.acknowledging = false, this.failure});

  final PostDetail detail;
  final bool acknowledging;
  final Failure? failure;
}

/// Counts acknowledgements made in this session, so lists that show what is
/// left to acknowledge (Home) load again.
class AcknowledgementsNotifier extends Notifier<int> {
  @override
  int build() => 0;

  void recorded() => state++;
}

final NotifierProvider<AcknowledgementsNotifier, int> acknowledgementsProvider =
    NotifierProvider<AcknowledgementsNotifier, int>(
      AcknowledgementsNotifier.new,
    );

/// One post, and acknowledging it.
class PostNotifier extends AsyncNotifier<PostView> {
  new(this.id);

  final String id;

  @override
  Future<PostView> build() async {
    ref.watch(sessionKeyProvider);
    final result = await ref.read(postsRepositoryProvider).post(id);
    return switch (result) {
      Ok(:final value) => PostView(detail: value),
      Err(:final failure) => throw failure,
    };
  }

  /// Records that this person has read the post. A second call while one is
  /// in flight does nothing.
  Future<void> acknowledge() async {
    final current = state.value;
    if (current == null ||
        current.acknowledging ||
        !current.detail.summary.awaitsAcknowledgement) {
      return;
    }
    state = AsyncData(PostView(detail: current.detail, acknowledging: true));
    final result = await ref.read(postsRepositoryProvider).acknowledge(id);
    if (!ref.mounted) return;
    switch (result) {
      case Ok(:final value):
        state = AsyncData(PostView(detail: current.detail.acknowledged(value)));
        ref.read(acknowledgementsProvider.notifier).recorded();
      case Err(failure: ApiFailure(code: 'ACK_NOT_REQUIRED')):
        ref.invalidateSelf();
      case Err(:final failure):
        state = AsyncData(PostView(detail: current.detail, failure: failure));
    }
  }
}

final AsyncNotifierProviderFamily<PostNotifier, PostView, String> postProvider =
    AsyncNotifierProvider.autoDispose.family<PostNotifier, PostView, String>(
      PostNotifier.new,
    );
