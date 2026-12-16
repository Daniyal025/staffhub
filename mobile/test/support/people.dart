import 'contracts.dart';

/// A directory row, from the fixture, with its own id and name.
Map<String, Object?> personRow(int n, {Map<String, Object?> also = const {}}) {
  final items = contract('directory')['items']! as List<Object?>;
  return {
    ...items.first! as Map<String, Object?>,
    'id': 'u$n',
    'fullName': 'Person $n',
    ...also,
  };
}

/// A directory page body.
Map<String, Object?> peoplePage(
  List<Map<String, Object?>> items, {
  int page = 1,
  int? total,
}) => {
  'items': items,
  'page': page,
  'pageSize': 20,
  'total': total ?? items.length,
};
