import 'contracts.dart';

/// A feed item, from the fixture, with its own id and title.
Map<String, Object?> postItem(int n, {Map<String, Object?> also = const {}}) {
  final items = contract('posts-feed')['items']! as List<Object?>;
  return {
    ...items.first! as Map<String, Object?>,
    'id': 'p$n',
    'title': 'Post $n',
    'isPinned': false,
    ...also,
  };
}

/// A feed page body.
Map<String, Object?> feedPage(
  List<Map<String, Object?>> items, {
  int page = 1,
  int? total,
}) => {
  'items': items,
  'page': page,
  'pageSize': 20,
  'total': total ?? items.length,
};

/// A post-detail body.
Map<String, Object?> postDetail(
  String id, {
  Map<String, Object?> also = const {},
}) => {...contract('post-detail'), 'id': id, ...also};
