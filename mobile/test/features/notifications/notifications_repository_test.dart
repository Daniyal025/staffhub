import 'package:flutter_test/flutter_test.dart';
import 'package:staffhub_mobile/core/api/paged.dart';
import 'package:staffhub_mobile/core/result/failure.dart';
import 'package:staffhub_mobile/core/result/result.dart';
import 'package:staffhub_mobile/features/notifications/data/notifications_repository.dart';
import 'package:staffhub_mobile/features/notifications/models/app_notification.dart';

import '../../support/contracts.dart';
import '../../support/fake_adapter.dart';

void main() {
  late FakeAdapter adapter;
  late NotificationsRepository repo;

  setUp(() {
    adapter = FakeAdapter();
    repo = NotificationsRepository(fakeDio(adapter));
  });

  test('decodes the notifications and unread-count fixtures', () async {
    adapter
      ..reply('GET /api/v1/notifications', 200, contract('notifications'))
      ..reply(
        'GET /api/v1/notifications/unread-count',
        200,
        contract('notifications-unread-count'),
      );
    final page = (await repo.list(
      unreadOnly: true,
    ) as Ok<Paged<AppNotification>, Failure>).value;
    expect(page.total, 4);
    expect(page.items.first.title, 'Welcome to the staff intranet');
    expect(page.items.first.readAt, isNull);
    expect(page.items[1].readAt, DateTime.utc(2026, 11, 27, 5, 49));
    expect(adapter.requests.first.uri.queryParameters, {
      'page': '1',
      'pageSize': '20',
      'unread': 'true',
    });
    expect(await repo.unreadCount(), const Ok<int, Failure>(1));
  });

  test('marks one and all as read', () async {
    adapter
      ..reply('POST /api/v1/notifications/n1/read', 204)
      ..reply('POST /api/v1/notifications/read-all', 204);
    expect(await repo.markRead('n1'), isA<Ok<void, Failure>>());
    expect(await repo.markAllRead(), isA<Ok<void, Failure>>());
  });
}
