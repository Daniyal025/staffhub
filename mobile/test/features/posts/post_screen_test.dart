import 'package:flutter_test/flutter_test.dart';
import 'package:material_ui/material_ui.dart';
import 'package:staffhub_mobile/features/auth/auth_controller.dart';

import '../../support/fake_adapter.dart';
import '../../support/fake_auth.dart';
import '../../support/posts.dart';
import '../../support/signed_in_api.dart';
import '../../support/test_app.dart';

void main() {
  late FakeAdapter adapter;

  Future<void> openPost(WidgetTester tester) async {
    adapter = FakeAdapter();
    replySignedInBasics(adapter);
    adapter.reply(
      'GET /api/v1/posts/p1',
      200,
      postDetail(
        'p1',
        also: {
          'title': 'New rota rules from January',
          'requiresAck': true,
          'acknowledgedAt': null,
        },
      ),
    );
    await pumpStaffHub(
      tester,
      auth: const AuthSignedIn(samSession),
      adapter: adapter,
    );
    routerOf(tester).go('/news/p1');
    await tester.pumpAndSettle();
  }

  testWidgets('shows the post and its author', (tester) async {
    await openPost(tester);
    expect(find.text('New rota rules from January'), findsOneWidget);
    expect(find.text('Alex Morgan'), findsOneWidget);
  });

  testWidgets('a post with no author opens and shows no byline', (
    tester,
  ) async {
    adapter = FakeAdapter();
    replySignedInBasics(adapter);
    adapter.reply(
      'GET /api/v1/posts/p1',
      200,
      postDetail('p1', also: {'title': 'An orphan post', 'author': null}),
    );
    await pumpStaffHub(
      tester,
      auth: const AuthSignedIn(samSession),
      adapter: adapter,
    );
    routerOf(tester).go('/news/p1');
    await tester.pumpAndSettle();
    expect(find.text('An orphan post'), findsOneWidget);
    expect(find.text('Alex Morgan'), findsNothing);
  });

  testWidgets('an author with no job title shows no stray comma', (
    tester,
  ) async {
    adapter = FakeAdapter();
    replySignedInBasics(adapter);
    final detail = postDetail('p1');
    adapter.reply('GET /api/v1/posts/p1', 200, {
      ...detail,
      'author': {...detail['author']! as Map<String, Object?>, 'jobTitle': ''},
    });
    await pumpStaffHub(
      tester,
      auth: const AuthSignedIn(samSession),
      adapter: adapter,
    );
    routerOf(tester).go('/news/p1');
    await tester.pumpAndSettle();
    expect(find.textContaining(RegExp('^, ')), findsNothing);
  });

  testWidgets("I've read this acknowledges once, then says when", (
    tester,
  ) async {
    await openPost(tester);
    adapter.on(
      'POST /api/v1/posts/p1/acknowledge',
      (_) => const FakeReply(
        200,
        body: {'acknowledgedAt': '2026-12-16T10:00:00.000Z'},
        delay: Duration(milliseconds: 50),
      ),
    );
    await tester.tap(find.text("I've read this"));
    await tester.tap(find.text("I've read this"), warnIfMissed: false);
    await tester.pumpAndSettle();
    expect(adapter.count('POST /api/v1/posts/p1/acknowledge'), 1);
    expect(find.text('You acknowledged this on Dec 16, 2026.'), findsOneWidget);
    expect(find.text("I've read this"), findsNothing);
  });

  testWidgets('large text on a narrow screen keeps the bar in view', (
    tester,
  ) async {
    tester.view
      ..physicalSize = const Size(320, 640)
      ..devicePixelRatio = 1;
    tester.platformDispatcher.textScaleFactorTestValue = 2;
    addTearDown(tester.view.reset);
    addTearDown(tester.platformDispatcher.clearTextScaleFactorTestValue);
    await openPost(tester);
    expect(tester.takeException(), isNull);
    final button = tester.getRect(find.text("I've read this"));
    expect(button.bottom, lessThanOrEqualTo(640));
    expect(button.top, greaterThanOrEqualTo(0));
  });
}
