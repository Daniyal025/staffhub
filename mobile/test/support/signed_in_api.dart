import 'contracts.dart';
import 'fake_adapter.dart';

/// Answers the calls every signed-in screen makes, from the API fixtures.
void replySignedInBasics(
  FakeAdapter adapter, {
  Map<String, Object?>? organization,
  Map<String, Object?>? dashboard,
  int unread = 0,
}) {
  adapter
    ..reply(
      'GET /api/v1/organization',
      200,
      organization ?? contract('organization'),
    )
    ..reply('GET /api/v1/notifications/unread-count', 200, {'count': unread})
    ..reply('GET /api/v1/dashboard', 200, dashboard ?? contract('dashboard'))
    ..reply('GET /api/v1/posts', 200, contract('posts-feed'));
}
