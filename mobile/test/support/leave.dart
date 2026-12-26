import 'contracts.dart';
import 'fake_adapter.dart';

/// The pending request from `leave-requests.json`, with [also] laid over it.
Map<String, Object?> pendingRequest({Map<String, Object?> also = const {}}) {
  final items = contract('leave-requests')['items']! as List<Object?>;
  return {...items.first! as Map<String, Object?>, ...also};
}

/// A page of leave requests.
Map<String, Object?> requestsPage(
  List<Map<String, Object?>> items, {
  int page = 1,
  int? total,
}) => {
  'items': items,
  'page': page,
  'pageSize': 20,
  'total': total ?? items.length,
};

/// Answers the Leave tab's calls from the fixtures.
void replyLeave(FakeAdapter adapter) => adapter
  ..reply('GET /api/v1/leave/balances', 200, contract('leave-balances'))
  ..reply('GET /api/v1/leave/requests', 200, contract('leave-requests'));
