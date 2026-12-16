import 'package:flutter/foundation.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_riverpod/misc.dart' show AsyncNotifierProviderFamily;
import 'package:staffhub_mobile/core/result/failure.dart';
import 'package:staffhub_mobile/core/result/result.dart';
import 'package:staffhub_mobile/features/auth/auth_controller.dart';
import 'package:staffhub_mobile/features/posts/data/posts_repository.dart';
import 'package:staffhub_mobile/features/posts/models/post.dart';

/// Which posts a feed shows.
@immutable
class FeedQuery {
  const new({this.kind, this.q = ''});

  final PostKind? kind;
  final String q;

  FeedQuery withKind(PostKind? kind) => FeedQuery(kind: kind, q: q);
  FeedQuery withSearch(String q) => FeedQuery(kind: kind, q: q.trim());

  @override
  bool operator ==(Object other) =>
      other is FeedQuery && other.kind == kind && other.q == q;

  @override
  int get hashCode => Object.hash(kind, q);
}

/// The posts loaded so far, and whether more are coming.
@immutable
class FeedState {
  const new({
    required this.items,
    required this.total,
    required this.page,
    this.loadingMore = false,
    this.loadMoreFailure,
  });

  final List<PostSummary> items;
  final int total;
  final int page;
  final bool loadingMore;
  final Failure? loadMoreFailure;

  bool get hasMore => items.length < total;

  FeedState copyWith({
    List<PostSummary>? items,
    int? total,
    int? page,
    bool? loadingMore,
    Failure? loadMoreFailure,
  }) => FeedState(
    items: items ?? this.items,
    total: total ?? this.total,
    page: page ?? this.page,
    loadingMore: loadingMore ?? this.loadingMore,
    loadMoreFailure: loadMoreFailure,
  );
}

/// One feed of posts, page by page.
class FeedNotifier extends AsyncNotifier<FeedState> {
  new(this.query);

  final FeedQuery query;

  @override
  Future<FeedState> build() async {
    ref.watch(sessionKeyProvider);
    final result = await _fetch(1);
    return switch (result) {
      Ok(:final value) => value,
      Err(:final failure) => throw failure,
    };
  }

  Future<Result<FeedState, Failure>> _fetch(int page) async {
    final result = await ref
        .read(postsRepositoryProvider)
        .feed(kind: query.kind, q: query.q, page: page);
    return switch (result) {
      Ok(:final value) => Ok(
        FeedState(items: value.items, total: value.total, page: value.page),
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
}

final AsyncNotifierProviderFamily<FeedNotifier, FeedState, FeedQuery>
feedProvider = AsyncNotifierProvider.autoDispose
    .family<FeedNotifier, FeedState, FeedQuery>(FeedNotifier.new);

/// The News tab's filter and search.
class NewsQueryNotifier extends Notifier<FeedQuery> {
  @override
  FeedQuery build() => const FeedQuery();

  void showKind(PostKind? kind) => state = state.withKind(kind);

  void search(String q) => state = state.withSearch(q);
}

final NotifierProvider<NewsQueryNotifier, FeedQuery> newsQueryProvider =
    NotifierProvider.autoDispose<NewsQueryNotifier, FeedQuery>(
      NewsQueryNotifier.new,
    );
