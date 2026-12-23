import 'package:flutter_test/flutter_test.dart';
import 'package:material_ui/material_ui.dart';
import 'package:staffhub_mobile/app/routes.dart';
import 'package:staffhub_mobile/features/auth/auth_controller.dart';

import '../../support/contracts.dart';
import '../../support/fake_adapter.dart';
import '../../support/fake_auth.dart';
import '../../support/leave.dart';
import '../../support/signed_in_api.dart';
import '../../support/test_app.dart';

void main() {
  late FakeAdapter adapter;
  const id = '9e98097b-5f8e-45c1-8496-548623aaf9de';

  Future<void> openRequest(
    WidgetTester tester,
    Map<String, Object?> request,
  ) async {
    tester.view
      ..physicalSize = const Size(800, 2000)
      ..devicePixelRatio = 1;
    addTearDown(tester.view.reset);
    adapter = FakeAdapter();
    replySignedInBasics(adapter);
    replyLeave(adapter);
    adapter.reply('GET /api/v1/leave/requests/${request['id']}', 200, request);
    await pumpStaffHub(
      tester,
      auth: const AuthSignedIn(samSession),
      adapter: adapter,
    );
    routerOf(tester).go(Routes.leaveRequestPath(request['id']! as String));
    await tester.pumpAndSettle();
  }

  testWidgets('shows the decision on an approved request', (tester) async {
    await openRequest(tester, contract('leave-request'));
    expect(find.text('Annual'), findsWidgets);
    expect(find.text('3 working days'), findsOneWidget);
    expect(find.text('Visiting relatives'), findsOneWidget);
    expect(
      find.text('Approved by Rania Gunawardena on Oct 8, 2026'),
      findsOneWidget,
    );
    expect(find.text('Cancel request'), findsNothing);
  });

  testWidgets('a request that can be cancelled offers it', (tester) async {
    await openRequest(tester, pendingRequest());
    expect(find.text('Cancel request'), findsOneWidget);
  });

  testWidgets('confirming cancels once, even on a double tap, then shows '
      'Cancelled', (tester) async {
    await openRequest(tester, pendingRequest());
    adapter.on(
      'POST /api/v1/leave/requests/$id/cancel',
      (_) => FakeReply(
        200,
        body: pendingRequest(also: {'status': 'cancelled', 'canCancel': false}),
        delay: const Duration(milliseconds: 100),
      ),
    );
    await tester.tap(find.text('Cancel request'));
    await tester.pumpAndSettle();
    expect(find.text('Cancel this request?'), findsOneWidget);
    final confirm = find.descendant(
      of: find.byType(AlertDialog),
      matching: find.text('Cancel request'),
    );
    await tester.tap(confirm);
    await tester.pump();
    // The dialog is still closing: two buttons say it for a moment.
    await tester.tap(find.text('Cancel request').first, warnIfMissed: false);
    await tester.pumpAndSettle();
    expect(adapter.count('POST /api/v1/leave/requests/$id/cancel'), 1);
    expect(find.text('Cancelled'), findsWidgets);
    expect(find.text('Request cancelled.'), findsOneWidget);
  });

  testWidgets('Keep it leaves the request alone', (tester) async {
    await openRequest(tester, pendingRequest());
    await tester.tap(find.text('Cancel request'));
    await tester.pumpAndSettle();
    await tester.tap(find.text('Keep it'));
    await tester.pumpAndSettle();
    expect(adapter.count('POST /api/v1/leave/requests/$id/cancel'), 0);
  });

  testWidgets('someone deciding first is explained', (tester) async {
    await openRequest(tester, pendingRequest());
    adapter.reply(
      'POST /api/v1/leave/requests/$id/cancel',
      409,
      problem(409, 'LEAVE_INVALID_TRANSITION'),
    );
    await tester.tap(find.text('Cancel request'));
    await tester.pumpAndSettle();
    await tester.tap(
      find.descendant(
        of: find.byType(AlertDialog),
        matching: find.text('Cancel request'),
      ),
    );
    await tester.pumpAndSettle();
    expect(
      find.text('Someone has already dealt with this request.'),
      findsOneWidget,
    );
  });

  testWidgets('a request this person may decide offers Approve and Reject', (
    tester,
  ) async {
    await openRequest(tester, pendingRequest(also: {'canDecide': true}));
    adapter.reply(
      'POST /api/v1/leave/requests/$id/approve',
      200,
      pendingRequest(also: {'status': 'approved', 'canCancel': false}),
    );
    expect(find.text('Reject'), findsOneWidget);
    await tester.tap(find.text('Approve'));
    await tester.pumpAndSettle();
    await tester.tap(
      find.descendant(
        of: find.byType(BottomSheet),
        matching: find.text('Approve'),
      ),
    );
    await tester.pumpAndSettle();
    expect(adapter.count('POST /api/v1/leave/requests/$id/approve'), 1);
    expect(find.text('Approved.'), findsOneWidget);
    expect(find.text('Reject'), findsNothing);
  });
}
