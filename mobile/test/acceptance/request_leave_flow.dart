import 'package:flutter_test/flutter_test.dart';
import 'package:material_ui/material_ui.dart';
import 'package:staffhub_mobile/app/routes.dart';
import 'package:staffhub_mobile/core/clock/clock.dart';
import 'package:staffhub_mobile/features/auth/auth_controller.dart';
import 'package:staffhub_mobile/features/leave/ui/request_leave_screen.dart';

import '../support/contracts.dart';
import '../support/fake_adapter.dart';
import '../support/fakes.dart';
import '../support/leave.dart';
import '../support/signed_in_api.dart';
import '../support/test_app.dart';

/// The app's one end-to-end story: enter the workspace, sign in as Sam,
/// request three days of Annual leave, and see it pending. The API answers
/// from its own contract fixtures; only the range picker is replaced.
Future<void> requestLeaveFlow(WidgetTester tester) async {
  final mine = <Map<String, Object?>>[];
  final created = pendingRequest(
    also: {
      'id': 'new-request',
      'leaveType': {
        'id': '09e739d0-44e6-473a-bf86-830efc65694a',
        'name': 'Annual',
        'colour': '#2563EB',
        'isPaid': true,
      },
      'startDate': '2027-03-03',
      'endDate': '2027-03-05',
      'workingDays': 3,
    },
  );
  final adapter = FakeAdapter();
  replySignedInBasics(adapter);
  adapter
    ..reply('GET /api/v1/workspaces/acme', 200, {
      'slug': 'acme',
      'name': 'Acme Health',
    })
    ..reply('POST /api/v1/auth/login', 200, sessionBody())
    ..reply('GET /api/v1/leave/balances', 200, contract('leave-balances'))
    ..on(
      'GET /api/v1/leave/requests',
      (_) => FakeReply(200, body: requestsPage(mine)),
    )
    ..reply('GET /api/v1/leave/types', 200, contract('leave-types'))
    ..reply('GET /api/v1/leave/working-days', 200, {'workingDays': 3})
    ..on('POST /api/v1/leave/requests', (_) {
      mine.add(created);
      return FakeReply(201, body: created);
    });

  await pumpStaffHub(
    tester,
    auth: const AuthSignedOut(),
    adapter: adapter,
    overrides: [
      clockProvider.overrideWithValue(FixedClock(DateTime(2027, 3, 1, 9))),
      dateRangePickerProvider.overrideWithValue(
        (context, {required first, required last}) async => DateTimeRange(
          start: DateTime(2027, 3, 3),
          end: DateTime(2027, 3, 5),
        ),
      ),
    ],
  );
  expect(locationOf(tester), Routes.welcome);
  await tester.tap(find.text('Enter your workspace'));
  await tester.pumpAndSettle();
  expect(locationOf(tester), Routes.workspace);

  await tester.enterText(
    find.widgetWithText(TextFormField, 'Workspace name'),
    'acme',
  );
  await tester.tap(find.text('Continue'));
  await tester.pumpAndSettle();
  expect(locationOf(tester), Routes.login);

  await tester.enterText(
    find.widgetWithText(TextFormField, 'Email'),
    'employee@staffhub.test',
  );
  await tester.enterText(
    find.widgetWithText(TextFormField, 'Password'),
    'correct horse',
  );
  await tester.tap(find.text('Sign in'));
  await tester.pumpAndSettle();
  expect(locationOf(tester), Routes.home);
  expect(find.text('Good morning, Sam'), findsOneWidget);

  await tester.tap(find.text('Leave').last);
  await tester.pumpAndSettle();
  expect(locationOf(tester), Routes.leave);

  await _tapVisible(tester, find.text('Request leave'));
  await _tapVisible(tester, find.text('Leave type'));
  await tester.tap(find.text('Annual').last);
  await tester.pumpAndSettle();
  await _tapVisible(tester, find.text('Choose dates'));
  expect(find.text('3 working days'), findsOneWidget);

  await _tapVisible(tester, find.text('Submit request'));
  expect(locationOf(tester), Routes.leave);
  expect(find.text('Request sent.'), findsOneWidget);
  // Below the balances on a phone-sized screen.
  await tester.scrollUntilVisible(
    find.text('Mar 3 – 5, 2027'),
    200,
    scrollable: find.byType(Scrollable).first,
  );
  expect(find.text('Mar 3 – 5, 2027'), findsOneWidget);
  expect(find.text('Pending'), findsWidgets);
  expect(adapter.count('POST /api/v1/leave/requests'), 1);
}

/// Scrolls [target] into view first: on a phone it may sit below the fold.
Future<void> _tapVisible(WidgetTester tester, Finder target) async {
  await tester.ensureVisible(target);
  await tester.pumpAndSettle();
  await tester.tap(target);
  await tester.pumpAndSettle();
}
