import 'package:flutter_test/flutter_test.dart';
import 'package:material_ui/material_ui.dart';
import 'package:staffhub_mobile/app/routes.dart';
import 'package:staffhub_mobile/features/auth/auth_controller.dart';
import 'package:staffhub_mobile/features/auth/models/public_user.dart';
import 'package:staffhub_mobile/features/auth/models/session.dart';

import '../../support/contracts.dart';
import '../../support/fake_adapter.dart';
import '../../support/fake_auth.dart';
import '../../support/signed_in_api.dart';
import '../../support/test_app.dart';
import '../../support/tickets.dart';

const alex = PublicUser(
  id: '31432d75-855c-476a-a195-cc02b3440fea',
  email: 'admin@staffhub.test',
  fullName: 'Alex Morgan',
  role: UserRole.owner,
);

const queuePath = 'GET /api/v1/admin/helpdesk/tickets';

void main() {
  late FakeAdapter adapter;

  Future<void> openHelpdesk(WidgetTester tester, Session session) async {
    tester.view
      ..physicalSize = const Size(800, 2400)
      ..devicePixelRatio = 1;
    addTearDown(tester.view.reset);
    adapter = FakeAdapter();
    replySignedInBasics(adapter);
    replyHelpdesk(adapter);
    adapter.reply(queuePath, 200, contract('admin-helpdesk-queue'));
    await pumpStaffHub(tester, auth: AuthSignedIn(session), adapter: adapter);
    routerOf(tester).go(Routes.helpdesk);
    await tester.pumpAndSettle();
  }

  testWidgets('an employee sees no Queue segment', (tester) async {
    await openHelpdesk(tester, samSession);
    expect(find.text('Queue'), findsNothing);
    expect(adapter.count(queuePath), 0);
  });

  testWidgets("an admin's queue shows HD-1001 and filters by Unassigned only", (
    tester,
  ) async {
    await openHelpdesk(
      tester,
      const Session(user: alex, workspaceSlug: 'acme'),
    );
    await tester.tap(find.text('Queue'));
    await tester.pumpAndSettle();
    expect(find.text('HD-1001'), findsOneWidget);
    expect(find.text('Unassigned'), findsWidgets);
    expect(find.text('Assigned to Alex Morgan'), findsWidgets);
    expect(adapter.seen(queuePath).last.uri.queryParameters, {
      'page': '1',
      'pageSize': '20',
    });
    await tester.tap(find.widgetWithText(FilterChip, 'Unassigned only'));
    await tester.pumpAndSettle();
    expect(
      adapter.seen(queuePath).last.uri.queryParameters['unassigned'],
      'true',
    );
  });

  testWidgets('searching waits for a pause, then asks once', (tester) async {
    await openHelpdesk(
      tester,
      const Session(user: alex, workspaceSlug: 'acme'),
    );
    await tester.tap(find.text('Queue'));
    await tester.pumpAndSettle();
    final before = adapter.count(queuePath);
    await tester.enterText(
      find.widgetWithText(TextField, 'Search tickets or HD-1042'),
      'HD-10',
    );
    await tester.pump(const Duration(milliseconds: 100));
    await tester.enterText(
      find.widgetWithText(TextField, 'Search tickets or HD-1042'),
      'HD-1001',
    );
    await tester.pump(const Duration(milliseconds: 350));
    await tester.pumpAndSettle();
    expect(adapter.count(queuePath), before + 1);
    expect(adapter.seen(queuePath).last.uri.queryParameters['q'], 'HD-1001');
  });
}
