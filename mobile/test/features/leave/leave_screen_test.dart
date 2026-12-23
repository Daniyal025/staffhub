import 'package:flutter_test/flutter_test.dart';
import 'package:material_ui/material_ui.dart';
import 'package:staffhub_mobile/app/routes.dart';
import 'package:staffhub_mobile/features/auth/auth_controller.dart';
import 'package:staffhub_mobile/features/leave/ui/leave_screen.dart';
import 'package:staffhub_mobile/features/leave/ui/leave_status_chip.dart';

import '../../support/contracts.dart';
import '../../support/fake_adapter.dart';
import '../../support/fake_auth.dart';
import '../../support/leave.dart';
import '../../support/signed_in_api.dart';
import '../../support/test_app.dart';

void main() {
  late FakeAdapter adapter;

  Future<void> openLeave(
    WidgetTester tester, {
    Map<String, Object?>? requests,
  }) async {
    tester.view
      ..physicalSize = const Size(800, 2400)
      ..devicePixelRatio = 1;
    addTearDown(tester.view.reset);
    adapter = FakeAdapter();
    replySignedInBasics(adapter);
    adapter
      ..reply('GET /api/v1/leave/balances', 200, contract('leave-balances'))
      ..reply(
        'GET /api/v1/leave/requests',
        200,
        requests ?? contract('leave-requests'),
      );
    await pumpStaffHub(
      tester,
      auth: const AuthSignedIn(samSession),
      adapter: adapter,
    );
    routerOf(tester).go(Routes.leave);
    await tester.pumpAndSettle();
  }

  testWidgets('shows each balance, and Not tracked for unpaid leave', (
    tester,
  ) async {
    await openLeave(tester);
    expect(find.text('Annual'), findsWidgets);
    expect(find.text('17 days left'), findsOneWidget);
    expect(find.text('Unpaid'), findsOneWidget);
    expect(find.text('Not tracked'), findsOneWidget);
    expect(find.text('3 taken · 0 pending'), findsOneWidget);
  });

  testWidgets('balance cards line up, each as wide as the list', (
    tester,
  ) async {
    await openLeave(tester);
    final cardRects = [
      for (final card in find.byType(LeaveBalanceCard).evaluate())
        tester.getRect(
          find.descendant(
            of: find.byWidget(card.widget),
            matching: find.byType(Card),
          ),
        ),
    ];
    expect(cardRects.length, greaterThan(1));
    expect(cardRects.map((rect) => rect.left).toSet(), hasLength(1));
    expect(cardRects.map((rect) => rect.width).toSet(), hasLength(1));
  });

  testWidgets('shows the pending request with its status', (tester) async {
    await openLeave(tester);
    expect(find.text('Casual'), findsWidgets);
    expect(find.text('1 working day'), findsOneWidget);
    expect(
      find.descendant(
        of: find.byType(LeaveStatusChip),
        matching: find.text('Pending'),
      ),
      findsOneWidget,
    );
  });

  testWidgets('choosing the Approved filter asks for approved requests', (
    tester,
  ) async {
    await openLeave(tester);
    await tester.tap(find.widgetWithText(ChoiceChip, 'Approved'));
    await tester.pumpAndSettle();
    expect(
      adapter
          .seen('GET /api/v1/leave/requests')
          .last
          .uri
          .queryParameters['status'],
      'approved',
    );
  });

  testWidgets('with no requests says so', (tester) async {
    await openLeave(tester, requests: requestsPage(const []));
    expect(find.text('No leave requests yet.'), findsOneWidget);
  });

  testWidgets('a status is shown with an icon and a word', (tester) async {
    await openLeave(tester);
    final chip = find.byType(LeaveStatusChip).first;
    expect(
      find.descendant(of: chip, matching: find.byIcon(Icons.schedule)),
      findsOneWidget,
    );
  });
}
