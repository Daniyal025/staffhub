import 'package:flutter_test/flutter_test.dart';
import 'package:material_ui/material_ui.dart';
import 'package:staffhub_mobile/app/routes.dart';
import 'package:staffhub_mobile/features/auth/auth_controller.dart';

import '../../support/fake_adapter.dart';
import '../../support/fake_auth.dart';
import '../../support/signed_in_api.dart';
import '../../support/test_app.dart';
import '../../support/tickets.dart';

void main() {
  late FakeAdapter adapter;

  Future<void> openHelpdesk(WidgetTester tester) async {
    tester.view
      ..physicalSize = const Size(800, 2000)
      ..devicePixelRatio = 1;
    addTearDown(tester.view.reset);
    adapter = FakeAdapter();
    replySignedInBasics(adapter);
    replyHelpdesk(adapter);
    await pumpStaffHub(
      tester,
      auth: const AuthSignedIn(samSession),
      adapter: adapter,
    );
    routerOf(tester).go(Routes.helpdesk);
    await tester.pumpAndSettle();
  }

  testWidgets('HD-1017 shows Overdue with an icon and text', (tester) async {
    await openHelpdesk(tester);
    expect(find.text('Your tickets'), findsOneWidget);
    expect(find.text('HD-1017'), findsOneWidget);
    expect(find.text('Cannot sign in to the rostering system'), findsOneWidget);
    expect(find.text('Overdue'), findsOneWidget);
    expect(find.byIcon(Icons.warning_amber), findsOneWidget);
    expect(find.text('Medium'), findsWidgets);
  });

  testWidgets('a status filter asks for that status', (tester) async {
    await openHelpdesk(tester);
    await tester.tap(find.widgetWithText(ChoiceChip, 'In progress'));
    await tester.pumpAndSettle();
    expect(
      adapter
          .seen('GET /api/v1/helpdesk/tickets')
          .last
          .uri
          .queryParameters['status'],
      'in_progress',
    );
  });

  testWidgets('with no tickets says how to raise one', (tester) async {
    tester.view
      ..physicalSize = const Size(800, 2000)
      ..devicePixelRatio = 1;
    addTearDown(tester.view.reset);
    adapter = FakeAdapter();
    replySignedInBasics(adapter);
    adapter.reply('GET /api/v1/helpdesk/tickets', 200, ticketsPage(const []));
    await pumpStaffHub(
      tester,
      auth: const AuthSignedIn(samSession),
      adapter: adapter,
    );
    routerOf(tester).go(Routes.helpdesk);
    await tester.pumpAndSettle();
    expect(
      find.text('No tickets yet. Raise one when you need help.'),
      findsOneWidget,
    );
    expect(find.text('New ticket'), findsOneWidget);
  });

  testWidgets('tapping a ticket opens it', (tester) async {
    await openHelpdesk(tester);
    replyTicket(adapter, ticketJson());
    await tester.tap(find.text('HD-1017'));
    await tester.pumpAndSettle();
    expect(locationOf(tester), Routes.ticketPath(hd1017));
    expect(
      find.text('My password was reset but the login page still refuses it.'),
      findsOneWidget,
    );
  });
}
