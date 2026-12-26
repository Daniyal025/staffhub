import 'package:flutter_test/flutter_test.dart';
import 'package:material_ui/material_ui.dart';
import 'package:staffhub_mobile/app/routes.dart';
import 'package:staffhub_mobile/core/clock/clock.dart';
import 'package:staffhub_mobile/features/auth/auth_controller.dart';
import 'package:staffhub_mobile/features/leave/ui/request_leave_screen.dart';

import '../../support/contracts.dart';
import '../../support/fake_adapter.dart';
import '../../support/fake_auth.dart';
import '../../support/fakes.dart';
import '../../support/leave.dart';
import '../../support/signed_in_api.dart';
import '../../support/test_app.dart';

void main() {
  late FakeAdapter adapter;
  late List<Map<String, Object?>> mine;
  DateTime? pickerFirst;
  DateTime? pickerLast;
  late DateTimeRange pickedRange;

  final picked = pendingRequest(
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

  Future<void> openForm(WidgetTester tester) async {
    tester.view
      ..physicalSize = const Size(800, 1600)
      ..devicePixelRatio = 1;
    addTearDown(tester.view.reset);
    adapter = FakeAdapter();
    mine = [];
    pickedRange = DateTimeRange(
      start: DateTime(2027, 3, 3),
      end: DateTime(2027, 3, 5),
    );
    replySignedInBasics(adapter);
    adapter
      ..reply('GET /api/v1/leave/balances', 200, contract('leave-balances'))
      ..on(
        'GET /api/v1/leave/requests',
        (_) => FakeReply(200, body: requestsPage(mine)),
      )
      ..reply('GET /api/v1/leave/types', 200, contract('leave-types'))
      ..reply('GET /api/v1/leave/working-days', 200, {'workingDays': 3});
    await pumpStaffHub(
      tester,
      auth: const AuthSignedIn(samSession),
      adapter: adapter,
      overrides: [
        clockProvider.overrideWithValue(FixedClock(DateTime(2027, 3, 1, 9))),
        dateRangePickerProvider.overrideWithValue((
          context, {
          required first,
          required last,
        }) async {
          pickerFirst = first;
          pickerLast = last;
          return pickedRange;
        }),
      ],
    );
    routerOf(tester).go(Routes.leave);
    await tester.pumpAndSettle();
    await tester.tap(find.text('Request leave'));
    await tester.pumpAndSettle();
    expect(locationOf(tester), Routes.requestLeave);
  }

  Future<void> fillIn(WidgetTester tester) async {
    await tester.tap(find.text('Leave type'));
    await tester.pumpAndSettle();
    await tester.tap(find.text('Annual').last);
    await tester.pumpAndSettle();
    await tester.tap(find.text('Choose dates'));
    await tester.pumpAndSettle();
  }

  FilledButton submitButton(WidgetTester tester) => tester.widget<FilledButton>(
    find.ancestor(
      of: find.text('Submit request'),
      matching: find.byWidgetPredicate((w) => w is FilledButton),
    ),
  );

  testWidgets('picking a type and dates shows the working-day count', (
    tester,
  ) async {
    await openForm(tester);
    await fillIn(tester);
    expect(find.text('3 working days'), findsOneWidget);
    final today = DateTime(2027, 3);
    // The API takes a start up to 30 days back, so sick leave can be
    // recorded afterwards.
    expect(pickerFirst, today.subtract(const Duration(days: 30)));
    expect(pickerLast, today.add(const Duration(days: 365)));
    expect(
      adapter.seen('GET /api/v1/leave/working-days').last.uri.queryParameters,
      {'startDate': '2027-03-03', 'endDate': '2027-03-05', 'halfDay': 'false'},
    );
  });

  testWidgets('Submit is disabled until a type and dates are chosen', (
    tester,
  ) async {
    await openForm(tester);
    expect(submitButton(tester).onPressed, isNull);
    await fillIn(tester);
    expect(submitButton(tester).onPressed, isNotNull);
  });

  testWidgets('a 409 LEAVE_OVERLAP shows the overlap wording', (tester) async {
    await openForm(tester);
    adapter.reply(
      'POST /api/v1/leave/requests',
      409,
      problem(409, 'LEAVE_OVERLAP'),
    );
    await fillIn(tester);
    await tester.tap(find.text('Submit request'));
    await tester.pumpAndSettle();
    expect(
      find.text('You already have leave booked on some of these days.'),
      findsOneWidget,
    );
    expect(locationOf(tester), Routes.requestLeave);
  });

  testWidgets('a 422 LEAVE_INSUFFICIENT_BALANCE shows the balance wording', (
    tester,
  ) async {
    await openForm(tester);
    adapter.reply(
      'POST /api/v1/leave/requests',
      422,
      problem(422, 'LEAVE_INSUFFICIENT_BALANCE'),
    );
    await fillIn(tester);
    await tester.tap(find.text('Submit request'));
    await tester.pumpAndSettle();
    expect(
      find.text("You don't have enough days left of this leave type."),
      findsOneWidget,
    );
  });

  testWidgets('a successful submit returns to Leave, says Request sent., and '
      'lists the new request', (tester) async {
    await openForm(tester);
    adapter.on('POST /api/v1/leave/requests', (_) {
      mine = [picked];
      return FakeReply(201, body: picked);
    });
    await fillIn(tester);
    await tester.enterText(
      find.widgetWithText(TextField, 'Reason (optional)'),
      '  ',
    );
    await tester.tap(find.text('Submit request'));
    await tester.pumpAndSettle();
    expect(locationOf(tester), Routes.leave);
    expect(find.text('Request sent.'), findsOneWidget);
    expect(find.text('Mar 3 – 5, 2027'), findsOneWidget);
    final body =
        adapter.seen('POST /api/v1/leave/requests').single.data!
            as Map<String, Object?>;
    expect(body, {
      'leaveTypeId': '09e739d0-44e6-473a-bf86-830efc65694a',
      'startDate': '2027-03-03',
      'endDate': '2027-03-05',
      'halfDay': false,
    });
  });

  testWidgets('a range across the new year says to split it, asks nothing of '
      'the API, and keeps Submit off', (tester) async {
    await openForm(tester);
    pickedRange = DateTimeRange(
      start: DateTime(2027, 12, 30),
      end: DateTime(2028, 1, 3),
    );
    await fillIn(tester);
    expect(
      find.text("Leave can't cross the new year. Split it into two requests."),
      findsOneWidget,
    );
    expect(find.text('Try again'), findsNothing);
    expect(adapter.seen('GET /api/v1/leave/working-days'), isEmpty);
    expect(submitButton(tester).onPressed, isNull);
  });

  testWidgets('dates with no working days say so, with no Try again, and '
      'keep Submit off', (tester) async {
    await openForm(tester);
    adapter.reply(
      'GET /api/v1/leave/working-days',
      422,
      problem(422, 'VALIDATION_FAILED'),
    );
    await fillIn(tester);
    expect(find.text('These dates have no working days.'), findsOneWidget);
    expect(find.text('Try again'), findsNothing);
    expect(submitButton(tester).onPressed, isNull);
  });

  testWidgets('a count that fails for another reason still offers Try again', (
    tester,
  ) async {
    await openForm(tester);
    adapter.reply(
      'GET /api/v1/leave/working-days',
      500,
      problem(500, 'INTERNAL'),
    );
    await fillIn(tester);
    expect(find.text("Couldn't count the days."), findsOneWidget);
    expect(find.text('Try again'), findsOneWidget);
  });
}
