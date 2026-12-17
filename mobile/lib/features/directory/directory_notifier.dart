import 'package:flutter/foundation.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_riverpod/misc.dart' show AsyncNotifierProviderFamily;
import 'package:staffhub_mobile/core/result/failure.dart';
import 'package:staffhub_mobile/core/result/result.dart';
import 'package:staffhub_mobile/features/auth/auth_controller.dart';
import 'package:staffhub_mobile/features/directory/data/directory_repository.dart';
import 'package:staffhub_mobile/features/directory/models/department.dart';
import 'package:staffhub_mobile/features/directory/models/person.dart';

/// Which people the directory shows.
@immutable
class DirectoryQuery {
  const new({this.q = '', this.departmentId});

  final String q;
  final String? departmentId;

  @override
  bool operator ==(Object other) =>
      other is DirectoryQuery &&
      other.q == q &&
      other.departmentId == departmentId;

  @override
  int get hashCode => Object.hash(q, departmentId);
}

/// The people loaded so far, and whether more are coming.
@immutable
class DirectoryState {
  const new({
    required this.items,
    required this.total,
    required this.page,
    this.loadingMore = false,
    this.loadMoreFailure,
  });

  final List<DirectoryPerson> items;
  final int total;
  final int page;
  final bool loadingMore;
  final Failure? loadMoreFailure;

  bool get hasMore => items.length < total;

  DirectoryState copyWith({
    List<DirectoryPerson>? items,
    int? total,
    int? page,
    bool? loadingMore,
    Failure? loadMoreFailure,
  }) => DirectoryState(
    items: items ?? this.items,
    total: total ?? this.total,
    page: page ?? this.page,
    loadingMore: loadingMore ?? this.loadingMore,
    loadMoreFailure: loadMoreFailure,
  );
}

/// The directory, page by page.
class DirectoryNotifier extends AsyncNotifier<DirectoryState> {
  new(this.query);

  final DirectoryQuery query;

  @override
  Future<DirectoryState> build() async {
    ref.watch(sessionKeyProvider);
    return switch (await _fetch(1)) {
      Ok(:final value) => value,
      Err(:final failure) => throw failure,
    };
  }

  Future<Result<DirectoryState, Failure>> _fetch(int page) async {
    final result = await ref
        .read(directoryRepositoryProvider)
        .people(q: query.q, departmentId: query.departmentId, page: page);
    return switch (result) {
      Ok(:final value) => Ok(
        DirectoryState(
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
}

final AsyncNotifierProviderFamily<
  DirectoryNotifier,
  DirectoryState,
  DirectoryQuery
>
directoryProvider = AsyncNotifierProvider.autoDispose
    .family<DirectoryNotifier, DirectoryState, DirectoryQuery>(
      DirectoryNotifier.new,
    );

/// The Directory tab's search and department filter.
class DirectoryQueryNotifier extends Notifier<DirectoryQuery> {
  @override
  DirectoryQuery build() => const DirectoryQuery();

  void search(String q) =>
      state = DirectoryQuery(q: q.trim(), departmentId: state.departmentId);

  void showDepartment(String? departmentId) =>
      state = DirectoryQuery(q: state.q, departmentId: departmentId);
}

final NotifierProvider<DirectoryQueryNotifier, DirectoryQuery>
directoryQueryProvider =
    NotifierProvider.autoDispose<DirectoryQueryNotifier, DirectoryQuery>(
      DirectoryQueryNotifier.new,
    );

/// Every department, for the filter. An empty list when they cannot load:
/// the filter is a convenience, and the list still works without it.
final FutureProvider<List<Department>> departmentsProvider =
    FutureProvider.autoDispose<List<Department>>((ref) async {
      ref.watch(sessionKeyProvider);
      final result = await ref.read(directoryRepositoryProvider).departments();
      return switch (result) {
        Ok(:final value) => value,
        Err() => const <Department>[],
      };
    });
