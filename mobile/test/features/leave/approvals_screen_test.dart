import 'package:flutter_test/flutter_test.dart';
import 'package:material_ui/material_ui.dart';
import 'package:staffhub_mobile/app/routes.dart';
import 'package:staffhub_mobile/features/auth/auth_controller.dart';
import 'package:staffhub_mobile/features/auth/models/public_user.dart';
import 'package:staffhub_mobile/features/auth/models/session.dart';

import '../../support/contracts.dart';
import '../../support/fake_adapter.dart';
import '../../support/fake_auth.dart';
import '../../support/leave.dart';
import '../../support/signed_in_api.dart';
import '../../support/test_app.dart';

const alex = PublicUser(
  id: '31432d75-855c-476a-a195-cc02b3440fea',
  email: 'admin@staffhub.test',
  fullName: 'Alex Morgan',
  role: UserRole.admin,
);

const alexSession = Session(user: alex, workspaceSlug: 'acme');

void main() {
  late FakeAdapter adapter;
  final waiting = (contract('leave-approvals')['items']! as List<Object?>)
      .cast<Map<String, Object?>>()
      .take(2)
      .toList();
  final aiko = waiting.first;
  final aikoId = aiko['id']! as String;

  Future<void> pumpAs(
    WidgetTester tester,
    Session session, {
    int pendingApprovals = 0,
  }) async {
    tester.view
      ..physicalSize = const Size(800, 2000)
      ..devicePixelRatio = 1;
    addTearDown(tester.view.reset);
    adapter = FakeAdapter();
    replySignedInBasics(
      adapter,
      dashboard: {
        ...contract('dashboard'),
        'pendingApprovals': pendingApprovals,
      },
    );
    replyLeave(adapter);
    adapter.reply('GET /api/v1/leave/approvals', 200, requestsPage(waiting));
    await pumpStaffHub(tester, auth: AuthSignedIn(session), adapter: adapter);
    routerOf(tester).go(Routes.leave);
    await tester.pumpAndSettle();
  }

  Future<void> openApprovals(WidgetTester tester) async {
    await pumpAs(tester, alexSession);
    await tester.tap(find.text('Approvals'));
    await tester.pumpAndSettle();
    expect(locationOf(tester), Routes.approvals);
  }

  Finder inSheet(String text) =>
      find.descendant(of: find.byType(BottomSheet), matching: find.text(text));

  testWidgets('an admin sees Approvals on Leave', (tester) async {
    await pumpAs(tester, alexSession);
    expect(find.text('Approvals'), findsOneWidget);
  });

  testWidgets('an employee with nothing waiting does not', (tester) async {
    await pumpAs(tester, samSession);
    expect(find.text('Approvals'), findsNothing);
  });

  testWidgets('an employee who manages someone with 2 waiting sees how many', (
    tester,
  ) async {
    final semantics = tester.ensureSemantics();
    await pumpAs(tester, samSession, pendingApprovals: 2);
    expect(find.bySemanticsLabel('Approvals, 2 waiting'), findsOneWidget);
    semantics.dispose();
  });

  testWidgets('lists who is waiting, with their dates and reason', (
    tester,
  ) async {
    await openApprovals(tester);
    expect(find.text('Aiko Sandoval'), findsOneWidget);
    expect(find.text('Exam preparation'), findsOneWidget);
    expect(find.text('2 working days'), findsOneWidget);
  });

  testWidgets('approving removes the row and shows Approved.', (tester) async {
    await openApprovals(tester);
    adapter.reply('POST /api/v1/leave/requests/$aikoId/approve', 200, {
      ...aiko,
      'status': 'approved',
      'canDecide': false,
    });
    await tester.tap(find.text('Approve').first);
    await tester.pumpAndSettle();
    expect(find.text("Approve Aiko Sandoval's leave?"), findsOneWidget);
    await tester.tap(inSheet('Approve'));
    await tester.pumpAndSettle();
    expect(find.text('Aiko Sandoval'), findsNothing);
    expect(find.text('Approved.'), findsOneWidget);
    expect(adapter.count('POST /api/v1/leave/requests/$aikoId/approve'), 1);
  });

  testWidgets('rejecting without a reason asks for one and sends nothing', (
    tester,
  ) async {
    await openApprovals(tester);
    await tester.tap(find.text('Reject').first);
    await tester.pumpAndSettle();
    expect(find.text("Reject Aiko Sandoval's leave?"), findsOneWidget);
    await tester.tap(inSheet('Reject'));
    await tester.pumpAndSettle();
    expect(find.text('Say why, so they know.'), findsOneWidget);
    expect(adapter.count('POST /api/v1/leave/requests/$aikoId/reject'), 0);
  });

  testWidgets('rejecting with a reason sends it', (tester) async {
    await openApprovals(tester);
    adapter.reply('POST /api/v1/leave/requests/$aikoId/reject', 200, {
      ...aiko,
      'status': 'rejected',
      'canDecide': false,
    });
    await tester.tap(find.text('Reject').first);
    await tester.pumpAndSettle();
    await tester.enterText(
      find.descendant(
        of: find.byType(BottomSheet),
        matching: find.byType(TextField),
      ),
      'Clash',
    );
    await tester.tap(inSheet('Reject'));
    await tester.pumpAndSettle();
    expect(
      adapter.seen('POST /api/v1/leave/requests/$aikoId/reject').single.data,
      {'note': 'Clash'},
    );
    expect(find.text('Rejected.'), findsOneWidget);
  });

  testWidgets('a double tap on Approve in the sheet posts once', (
    tester,
  ) async {
    await openApprovals(tester);
    adapter.on(
      'POST /api/v1/leave/requests/$aikoId/approve',
      (_) => FakeReply(
        200,
        body: {...aiko, 'status': 'approved', 'canDecide': false},
        delay: const Duration(milliseconds: 200),
      ),
    );
    await tester.tap(find.text('Approve').first);
    await tester.pumpAndSettle();
    await tester.tap(inSheet('Approve'));
    await tester.pump();
    await tester.tap(inSheet('Approve'), warnIfMissed: false);
    await tester.pumpAndSettle();
    expect(adapter.count('POST /api/v1/leave/requests/$aikoId/approve'), 1);
  });

  testWidgets('someone deciding first removes the row and says so', (
    tester,
  ) async {
    await openApprovals(tester);
    adapter.reply(
      'POST /api/v1/leave/requests/$aikoId/approve',
      409,
      problem(409, 'LEAVE_INVALID_TRANSITION'),
    );
    await tester.tap(find.text('Approve').first);
    await tester.pumpAndSettle();
    await tester.tap(inSheet('Approve'));
    await tester.pumpAndSettle();
    expect(find.text('Aiko Sandoval'), findsNothing);
    expect(
      find.text('Someone has already dealt with this request.'),
      findsOneWidget,
    );
  });

  testWidgets('with nothing waiting says so', (tester) async {
    await pumpAs(tester, alexSession);
    adapter.reply('GET /api/v1/leave/approvals', 200, requestsPage(const []));
    await tester.tap(find.text('Approvals'));
    await tester.pumpAndSettle();
    expect(find.text('Nothing waiting for you.'), findsOneWidget);
  });
}
