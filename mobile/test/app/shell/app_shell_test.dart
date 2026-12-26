import 'package:flutter_test/flutter_test.dart';
import 'package:material_ui/material_ui.dart';
import 'package:staffhub_mobile/features/auth/auth_controller.dart';

import '../../support/contracts.dart';
import '../../support/fake_adapter.dart';
import '../../support/fake_auth.dart';
import '../../support/signed_in_api.dart';
import '../../support/test_app.dart';

void main() {
  Future<void> pumpShell(
    WidgetTester tester, {
    double width = 400,
    Map<String, Object?>? organization,
    int unread = 0,
  }) async {
    tester.view
      ..physicalSize = Size(width, 800)
      ..devicePixelRatio = 1;
    addTearDown(tester.view.reset);
    final adapter = FakeAdapter();
    replySignedInBasics(adapter, organization: organization, unread: unread);
    await pumpStaffHub(
      tester,
      auth: const AuthSignedIn(samSession),
      adapter: adapter,
    );
  }

  testWidgets(
    'a phone gets a navigation bar with five tabs, the fifth Helpdesk',
    (tester) async {
      await pumpShell(tester);
      expect(find.byType(NavigationBar), findsOneWidget);
      expect(find.byType(NavigationDestination), findsNWidgets(5));
      String label(int index) => tester
          .widget<NavigationDestination>(
            find.byType(NavigationDestination).at(index),
          )
          .label;
      expect(label(3), 'Leave');
      expect(label(4), 'Helpdesk');
      expect(find.byType(NavigationRail), findsNothing);
      expect(find.text('Test Organisation'), findsOneWidget);
    },
  );

  testWidgets('a wide screen gets a navigation rail', (tester) async {
    await pumpShell(tester, width: 800);
    expect(find.byType(NavigationRail), findsOneWidget);
    expect(find.byType(NavigationBar), findsNothing);
  });

  testWidgets('the bell says how many notifications are unread', (
    tester,
  ) async {
    final semantics = tester.ensureSemantics();
    await pumpShell(tester, unread: 3);
    expect(find.bySemanticsLabel('Notifications, 3 unread'), findsOneWidget);
    semantics.dispose();
  });

  testWidgets('a demo workspace shows the demo banner', (tester) async {
    await pumpShell(
      tester,
      organization: {
        ...contract('organization'),
        'isSandbox': true,
        'expiresAt': DateTime.now()
            .add(const Duration(hours: 5, minutes: 30))
            .toUtc()
            .toIso8601String(),
      },
    );
    expect(find.textContaining('This is a demo workspace.'), findsOneWidget);
  });

  testWidgets('a real workspace shows no demo banner', (tester) async {
    await pumpShell(tester);
    expect(find.textContaining('demo workspace'), findsNothing);
  });

  testWidgets('choosing a tab moves to it', (tester) async {
    await pumpShell(tester);
    await tester.tap(find.text('News').last);
    await tester.pumpAndSettle();
    expect(locationOf(tester), '/news');
  });

  testWidgets('resuming the app reloads a failed organisation', (tester) async {
    final adapter = FakeAdapter();
    replySignedInBasics(adapter);
    var calls = 0;
    adapter.on('GET /api/v1/organization', (_) {
      calls++;
      return calls == 1
          ? FakeReply(500, body: problem(500, 'INTERNAL'))
          : FakeReply(200, body: contract('organization'));
    });
    await pumpStaffHub(
      tester,
      auth: const AuthSignedIn(samSession),
      adapter: adapter,
    );
    expect(find.text('Test Organisation'), findsNothing);
    [
      AppLifecycleState.inactive,
      AppLifecycleState.hidden,
      AppLifecycleState.paused,
      AppLifecycleState.hidden,
      AppLifecycleState.inactive,
      AppLifecycleState.resumed,
    ].forEach(tester.binding.handleAppLifecycleStateChanged);
    await tester.pumpAndSettle();
    expect(find.text('Test Organisation'), findsOneWidget);
  });
}
