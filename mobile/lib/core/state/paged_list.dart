import 'package:flutter/foundation.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:staffhub_mobile/core/api/paged.dart';
import 'package:staffhub_mobile/core/result/failure.dart';
import 'package:staffhub_mobile/core/result/result.dart';

/// The items of a paged list loaded so far, and whether more are coming.
@immutable
class PagedList<T> {
  const new({
    required this.items,
    required this.total,
    required this.page,
    this.loadingMore = false,
    this.loadMoreFailure,
  });

  /// The first page as a list.
  factory fromPage(Paged<T> page) =>
      PagedList(items: page.items, total: page.total, page: page.page);

  final List<T> items;
  final int total;
  final int page;
  final bool loadingMore;
  final Failure? loadMoreFailure;

  bool get hasMore => items.length < total;

  PagedList<T> copyWith({
    List<T>? items,
    int? total,
    int? page,
    bool? loadingMore,
    Failure? loadMoreFailure,
  }) => PagedList(
    items: items ?? this.items,
    total: total ?? this.total,
    page: page ?? this.page,
    loadingMore: loadingMore ?? this.loadingMore,
    loadMoreFailure: loadMoreFailure,
  );

  /// This list without the items [test] picks, the total shrunk to match.
  PagedList<T> without(bool Function(T item) test) {
    final kept = [
      for (final item in items)
        if (!test(item)) item,
    ];
    return copyWith(items: kept, total: total - (items.length - kept.length));
  }

  /// This list with [item] in place of the item [test] picks.
  PagedList<T> replacing(bool Function(T item) test, T item) => copyWith(
    items: [
      for (final old in items)
        if (test(old)) item else old,
    ],
  );
}

/// A list the API pages, loaded a page at a time.
abstract class PagedNotifier<T> extends AsyncNotifier<PagedList<T>> {
  /// Asks the API for [page].
  Future<Result<Paged<T>, Failure>> fetchPage(int page);

  /// The first page; call from `build` after watching what it depends on.
  Future<PagedList<T>> loadFirst() async => switch (await fetchPage(1)) {
    Ok(:final value) => PagedList.fromPage(value),
    Err(:final failure) => throw failure,
  };

  /// Loads the next page. Does nothing while loading or when all are in.
  Future<void> loadMore() async {
    final current = state.value;
    if (current == null || current.loadingMore || !current.hasMore) return;
    state = AsyncData(current.copyWith(loadingMore: true));
    final result = await fetchPage(current.page + 1);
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
