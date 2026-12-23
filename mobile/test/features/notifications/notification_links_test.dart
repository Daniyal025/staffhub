import 'package:flutter_test/flutter_test.dart';
import 'package:staffhub_mobile/features/notifications/notification_links.dart';

void main() {
  test('post and person links open in the app', () {
    expect(appRouteForLink('/posts/abc'), '/news/abc');
    expect(appRouteForLink('/directory/u1'), '/directory/u1');
  });

  test('leave and ticket links open in the app', () {
    expect(appRouteForLink('/leave/requests/r1'), '/leave/requests/r1');
    expect(appRouteForLink('/leave/approvals'), '/leave/approvals');
    expect(appRouteForLink('/helpdesk/tickets/t1'), '/helpdesk/tickets/t1');
  });

  test('anything else has no app page yet', () {
    expect(appRouteForLink('/documents/x'), isNull);
    expect(appRouteForLink('/leave/requests/'), isNull);
    expect(appRouteForLink('/helpdesk/tickets/t1/x'), isNull);
    expect(appRouteForLink('/posts/'), isNull);
    expect(appRouteForLink('/posts/a/b'), isNull);
    expect(appRouteForLink('https://evil.test/posts/abc'), isNull);
    expect(appRouteForLink(null), isNull);
  });
}
