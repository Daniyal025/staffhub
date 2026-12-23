import 'package:dio/dio.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:material_ui/material_ui.dart' show Size;
import 'package:staffhub_mobile/app/routes.dart';
import 'package:staffhub_mobile/core/api/api_providers.dart';
import 'package:staffhub_mobile/core/clock/clock.dart';
import 'package:staffhub_mobile/features/auth/auth_controller.dart';
import 'package:staffhub_mobile/features/home/ui/home_screen.dart';

import '../../support/contracts.dart';
import '../../support/fake_adapter.dart';
import '../../support/fake_auth.dart';
import '../../support/fakes.dart';
import '../../support/leave.dart';
import '../../support/pump_app.dart';
import '../../support/signed_in_api.dart';
import '../../support/test_app.dart';
import '../../support/tickets.dart';

void main() {
  late FakeAdapter adapter;

  Future<void> pumpHome(
    WidgetTester tester, {
    Map<String, Object?>? dashboard,
    bool reply = true,
  }) async {
    tester.view
      ..physicalSize = const Size(800, 2400)
      ..devicePixelRatio = 1;
    addTearDown(tester.view.reset);
    if (reply) replySignedInBasics(adapter, dashboard: dashboard);
    await pumpApp(
      tester,
      const HomeScreen(),
      overrides: [
        clockProvider.overrideWithValue(FixedClock(DateTime(2026, 12, 16, 9))),
        authControllerProvider.overrideWith(
          () => FakeAuthController(const AuthSignedIn(samSession)),
        ),
        apiDioProvider.overrideWithValue(fakeDio(adapter)),
      ],
    );
    await tester.pumpAndSettle();
  }

  /// The whole app on Home, so the tabs can be moved between.
  Future<void> pumpWhole(WidgetTester tester, FakeAdapter app) async {
    tester.view
      ..physicalSize = const Size(800, 2400)
      ..devicePixelRatio = 1;
    addTearDown(tester.view.reset);
    await pumpStaffHub(
      tester,
      auth: const AuthSignedIn(samSession),
      adapter: app,
    );
    await tester.pumpAndSettle();
    expect(locationOf(tester), Routes.home);
  }

  setUp(() => adapter = FakeAdapter());

  testWidgets('greets the person by the time of day', (tester) async {
    await pumpHome(tester);
    expect(find.text('Good morning, Sam'), findsOneWidget);
  });

  testWidgets('lists announcements still to acknowledge', (tester) async {
    await pumpHome(tester);
    final feed = contract('posts-feed')['items']! as List<Object?>;
    final waiting = feed.cast<Map<String, Object?>>().firstWhere(
      (p) => p['requiresAck'] == true && p['acknowledgedAt'] == null,
    );
    expect(find.text('To acknowledge'), findsOneWidget);
    expect(find.text(waiting['title']! as String), findsWidgets);
    expect(
      adapter.seen('GET /api/v1/posts').single.uri.queryParameters['kind'],
      'announcement',
    );
  });

  testWidgets('shows leave balances, tickets and holidays', (tester) async {
    await pumpHome(tester);
    expect(find.text('17 of 20 days left'), findsOneWidget);
    expect(find.text('Annual'), findsOneWidget);
    expect(find.text('1 overdue'), findsOneWidget);
    expect(find.text('Christmas Day'), findsOneWidget);
    expect(find.text('Fri, Dec 25'), findsOneWidget);
    expect(find.textContaining('waiting for you'), findsNothing);
  });

  testWidgets("Home with 3 pending approvals shows '3 leave requests waiting "
      "for you', which opens Approvals", (tester) async {
    final app = FakeAdapter();
    replySignedInBasics(
      app,
      dashboard: {...contract('dashboard'), 'pendingApprovals': 3},
    );
    app.reply('GET /api/v1/leave/approvals', 200, contract('leave-approvals'));
    await pumpWhole(tester, app);
    expect(find.text('Needs you'), findsOneWidget);
    await tester.tap(find.text('3 leave requests waiting for you'));
    await tester.pumpAndSettle();
    expect(locationOf(tester), Routes.approvals);
  });

  testWidgets("Home's Annual card opens Leave", (tester) async {
    final app = FakeAdapter();
    replySignedInBasics(app);
    replyLeave(app);
    await pumpWhole(tester, app);
    await tester.tap(find.text('Annual'));
    await tester.pumpAndSettle();
    expect(locationOf(tester), Routes.leave);
  });

  testWidgets("Home's tickets open Helpdesk", (tester) async {
    final app = FakeAdapter();
    replySignedInBasics(app);
    replyHelpdesk(app);
    await pumpWhole(tester, app);
    await tester.tap(find.text('1 overdue'));
    await tester.pumpAndSettle();
    expect(locationOf(tester), Routes.helpdesk);
  });

  testWidgets('an error offers Try again, which loads again', (tester) async {
    replySignedInBasics(adapter);
    var calls = 0;
    adapter.on('GET /api/v1/dashboard', (options) {
      calls++;
      if (calls == 1) {
        throw DioException(
          requestOptions: options,
          type: DioExceptionType.connectionError,
        );
      }
      return FakeReply(200, body: contract('dashboard'));
    });
    await pumpHome(tester, reply: false);
    expect(
      find.text("Can't reach StaffHub. Check your connection and try again."),
      findsOneWidget,
    );
    await tester.tap(find.text('Try again'));
    await tester.pumpAndSettle();
    expect(find.text('Good morning, Sam'), findsOneWidget);
    expect(calls, 2);
  });

  testWidgets('Home shows the dashboard when the announcements call fails, '
      'and Try again reloads only that section', (tester) async {
    replySignedInBasics(adapter);
    var posts = 0;
    adapter.on('GET /api/v1/posts', (_) {
      posts++;
      return posts == 1
          ? FakeReply(500, body: problem(500, 'INTERNAL'))
          : FakeReply(200, body: contract('posts-feed'));
    });
    await pumpHome(tester, reply: false);
    expect(find.text('Good morning, Sam'), findsOneWidget);
    expect(find.text("Couldn't load announcements."), findsOneWidget);
    await tester.tap(find.text('Try again'));
    await tester.pumpAndSettle();
    expect(find.text("Couldn't load announcements."), findsNothing);
    expect(find.text('To acknowledge'), findsOneWidget);
    expect(adapter.count('GET /api/v1/dashboard'), 1);
    expect(posts, 2);
  });
}
