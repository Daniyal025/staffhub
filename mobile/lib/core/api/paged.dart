import 'package:flutter/foundation.dart';

/// One page of a list the API pages.
@immutable
class Paged<T> {
  const new({
    required this.items,
    required this.page,
    required this.pageSize,
    required this.total,
  });

  factory fromJson(
    Map<String, Object?> json,
    T Function(Map<String, Object?> item) fromItem,
  ) => Paged(
    items: [
      for (final item in json['items']! as List<Object?>)
        fromItem(item! as Map<String, Object?>),
    ],
    page: json['page']! as int,
    pageSize: json['pageSize']! as int,
    total: json['total']! as int,
  );

  final List<T> items;
  final int page;
  final int pageSize;
  final int total;

  /// Whether a later page holds more items.
  bool get hasMore => page * pageSize < total;
}
