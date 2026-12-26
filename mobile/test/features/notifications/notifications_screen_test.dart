import 'package:flutter_test/flutter_test.dart';
import 'package:staffhub_mobile/app/routes.dart';
import 'package:staffhub_mobile/features/auth/auth_controller.dart';

import '../../support/contracts.dart';
import '../../support/fake_adapter.dart';
import '../../support/fake_auth.dart';
import '../../support/layout.dart';
import '../../support/posts.dart';
import '../../support/signed_in_api.dart';
import '../../support/test_app.dart';

Map<String, Object?> note(
  String id, {
  String? link,
  String title = 'A notification',
  String? readAt,
  String? body = 'Something happened.',
}) => {
  'id': id,
  'type': 'announcement.published',
  'title': title,
  'body': body,
  'link': link,
  'readAt': readAt,
  'createdAt': '2026-12-07T13:56:00.000Z',
};

void main() {
  late FakeAdapter adapter;
  final leaveId = contract('leave-request')['id']! as String;

  Future<void> openNotifications(
    WidgetTester tester,
    List<Map<String, Object?>> items,
  ) async {
    adapter = FakeAdapter();
    replySignedInBasics(adapter, unread: 1);
    adapter
      ..reply('GET /api/v1/notifications', 200, {
        'items': items,
        'page': 1,
        'pageSize': 20,
        'total': items.length,
      })
      ..reply('GET /api/v1/posts/p9', 200, postDetail('p9'));
    await pumpStaffHub(
      tester,
      auth: const AuthSignedIn(samSession),
      adapter: adapter,
    );
    await tester.tap(find.byTooltip('Notifications, 1 unread'));
    await tester.pumpAndSettle();
    expect(locationOf(tester), Routes.notifications);
  }

  // The tile merges its semantics, so the label starts with "Unread".
  Finder unreadDot() => find.bySemanticsLabel(RegExp(r'^Unread\n'));

  testWidgets('tapping an unread post notification reads it and opens it', (
    tester,
  ) async {
    await openNotifications(tester, [
      note('n1', link: '/posts/p9', title: 'Flu clinic'),
    ]);
    adapter.reply('POST /api/v1/notifications/n1/read', 204);
    final countsBefore = adapter.count(
      'GET /api/v1/notifications/unread-count',
    );
    await tester.tap(find.text('Flu clinic'));
    await tester.pumpAndSettle();
    expect(adapter.count('POST /api/v1/notifications/n1/read'), 1);
    expect(locationOf(tester), '/news/p9');
    // Hidden screens pause their providers: the badge refetches once Home
    // shows again.
    routerOf(tester)
      ..pop()
      ..pop();
    await tester.pumpAndSettle();
    expect(locationOf(tester), Routes.home);
    expect(
      adapter.count('GET /api/v1/notifications/unread-count'),
      greaterThan(countsBefore),
    );
  });

  testWidgets('tapping a leave-decision notification opens that request', (
    tester,
  ) async {
    await openNotifications(tester, [
      note('n3', link: '/leave/requests/$leaveId', title: 'Leave approved'),
    ]);
    adapter
      ..reply('POST /api/v1/notifications/n3/read', 204)
      ..reply(
        'GET /api/v1/leave/requests/$leaveId',
        200,
        contract('leave-request'),
      );
    await tester.tap(find.text('Leave approved'));
    await tester.pumpAndSettle();
    expect(locationOf(tester), Routes.leaveRequestPath(leaveId));
    expect(find.text('Visiting relatives'), findsOneWidget);
  });

  testWidgets('a notification with no app page points to the portal', (
    tester,
  ) async {
    await openNotifications(tester, [
      note('n2', link: '/documents/d1', title: 'New policy'),
    ]);
    adapter.reply('POST /api/v1/notifications/n2/read', 204);
    await tester.tap(find.text('New policy'));
    await tester.pump();
    expect(find.text('Open this on the web portal for now.'), findsOneWidget);
    expect(locationOf(tester), Routes.notifications);
    await tester.pumpAndSettle(const Duration(seconds: 5));
  });

  testWidgets('Mark all as read reads everything', (tester) async {
    final semantics = tester.ensureSemantics();
    await openNotifications(tester, [note('n1'), note('n2')]);
    expect(unreadDot(), findsNWidgets(2));
    adapter.reply('POST /api/v1/notifications/read-all', 204);
    await tester.tap(find.byTooltip('Mark all as read'));
    await tester.pumpAndSettle();
    expect(adapter.count('POST /api/v1/notifications/read-all'), 1);
    expect(unreadDot(), findsNothing);
    semantics.dispose();
  });

  testWidgets('a failed mark-read puts the unread dot back', (tester) async {
    final semantics = tester.ensureSemantics();
    await openNotifications(tester, [
      // A link with no app page, so the list stays on screen.
      note('n3', link: '/documents/d1', title: 'Leave approved'),
    ]);
    adapter.reply(
      'POST /api/v1/notifications/n3/read',
      500,
      problem(500, 'INTERNAL'),
    );
    await tester.tap(find.text('Leave approved'));
    await tester.pumpAndSettle();
    expect(unreadDot(), findsOneWidget);
    semantics.dispose();
  });

  testWidgets('nothing left says so', (tester) async {
    await openNotifications(tester, []);
    expect(find.text("You're all caught up."), findsOneWidget);
  });

  testWidgets('a notification with an empty body shows only its title and '
      'time', (tester) async {
    final semantics = tester.ensureSemantics();
    await openNotifications(tester, [
      note(
        'n1',
        title: 'Quiet one',
        body: '',
        readAt: '2026-12-07T14:00:00.000Z',
      ),
    ]);
    expect(
      find.bySemanticsLabel(RegExp(r'^Quiet one\n[^\n]+$')),
      findsOneWidget,
    );
    semantics.dispose();
  });

  testWidgets('at text scale 2.0 on a 640x360 landscape screen the '
      'notifications can be scrolled to the last one', (tester) async {
    useCrampedLandscape(tester);
    await openNotifications(tester, [
      note('n1', title: 'First one'),
      note('n2', title: 'Last one'),
    ]);
    await scrollTo(tester, find.text('Last one'));
  });
}
