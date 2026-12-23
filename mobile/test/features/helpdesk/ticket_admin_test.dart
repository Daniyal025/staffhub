import 'package:flutter_test/flutter_test.dart';
import 'package:material_ui/material_ui.dart';
import 'package:staffhub_mobile/app/routes.dart';
import 'package:staffhub_mobile/features/auth/auth_controller.dart';
import 'package:staffhub_mobile/features/auth/models/public_user.dart';
import 'package:staffhub_mobile/features/auth/models/session.dart';
import 'package:staffhub_mobile/features/helpdesk/models/ticket.dart';

import '../../support/contracts.dart';
import '../../support/fake_adapter.dart';
import '../../support/signed_in_api.dart';
import '../../support/test_app.dart';
import '../../support/tickets.dart';

const alex = PublicUser(
  id: '31432d75-855c-476a-a195-cc02b3440fea',
  email: 'admin@staffhub.test',
  fullName: 'Alex Morgan',
  role: UserRole.owner,
);

void main() {
  late FakeAdapter adapter;
  final patch = 'PATCH /api/v1/admin/helpdesk/tickets/$hd1017';
  final managed = ticketJson(also: {'canManage': true});

  Future<void> openTicket(
    WidgetTester tester,
    Map<String, Object?> ticket,
  ) async {
    tester.view
      ..physicalSize = const Size(800, 2600)
      ..devicePixelRatio = 1;
    addTearDown(tester.view.reset);
    adapter = FakeAdapter();
    replySignedInBasics(adapter);
    replyHelpdesk(adapter);
    replyTicket(adapter, ticket);
    adapter.reply('GET /api/v1/admin/users', 200, contract('admin-users'));
    await pumpStaffHub(
      tester,
      auth: const AuthSignedIn(Session(user: alex, workspaceSlug: 'acme')),
      adapter: adapter,
    );
    routerOf(tester).go(Routes.ticketPath(hd1017));
    await tester.pumpAndSettle();
  }

  TicketStatus? shownStatus(WidgetTester tester) => tester
      .widget<DropdownButton<TicketStatus>>(
        find.byType(DropdownButton<TicketStatus>),
      )
      .value;

  List<TicketStatus?> offeredStatuses(WidgetTester tester) => [
    for (final item
        in tester
            .widget<DropdownButton<TicketStatus>>(
              find.byType(DropdownButton<TicketStatus>),
            )
            .items!)
      item.value,
  ];

  testWidgets('an open ticket cannot be closed straight away', (tester) async {
    await openTicket(tester, {...managed, 'status': 'open'});
    expect(offeredStatuses(tester), [
      TicketStatus.open,
      TicketStatus.inProgress,
      TicketStatus.resolved,
    ]);
  });

  testWidgets('a resolved ticket can reopen or close', (tester) async {
    await openTicket(tester, {...managed, 'status': 'resolved'});
    expect(offeredStatuses(tester), [
      TicketStatus.open,
      TicketStatus.resolved,
      TicketStatus.closed,
    ]);
  });

  testWidgets('a closed ticket offers no other status', (tester) async {
    await openTicket(tester, {...managed, 'status': 'closed'});
    expect(offeredStatuses(tester), [TicketStatus.closed]);
  });

  testWidgets('a ticket someone may not manage has no admin panel', (
    tester,
  ) async {
    await openTicket(tester, ticketJson());
    expect(find.byType(DropdownButton<TicketStatus>), findsNothing);
  });

  testWidgets('changing status to Resolved PATCHes it and shows Saved.', (
    tester,
  ) async {
    await openTicket(tester, managed);
    final resolved = {...managed, 'status': 'resolved'};
    adapter.on(patch, (_) {
      adapter.reply('GET /api/v1/helpdesk/tickets/$hd1017', 200, resolved);
      return FakeReply(200, body: resolved);
    });
    await tester.tap(find.byType(DropdownButton<TicketStatus>));
    await tester.pumpAndSettle();
    await tester.tap(find.text('Resolved').last);
    await tester.pumpAndSettle();
    expect(adapter.seen(patch).single.data, {'status': 'resolved'});
    expect(find.text('Saved.'), findsOneWidget);
    expect(shownStatus(tester), TicketStatus.resolved);
  });

  testWidgets('assigning Alex Morgan PATCHes the id', (tester) async {
    await openTicket(tester, {...managed, 'assignee': null});
    adapter.reply(patch, 200, managed);
    await tester.tap(find.byType(DropdownButton<String>));
    await tester.pumpAndSettle();
    await tester.tap(find.text('Alex Morgan').last);
    await tester.pumpAndSettle();
    final alexInUsers = (contract('admin-users')['items']! as List<Object?>)
        .cast<Map<String, Object?>>()
        .firstWhere((person) => person['fullName'] == 'Alex Morgan');
    expect(adapter.seen(patch).single.data, {'assigneeId': alexInUsers['id']});
    expect(find.text('Saved.'), findsOneWidget);
  });

  testWidgets(
    'a 409 TICKET_INVALID_TRANSITION restores the old status and shows the '
    'wording',
    (tester) async {
      await openTicket(tester, managed);
      // Someone else closed it first, so the API refuses this move.
      adapter.reply(patch, 409, problem(409, 'TICKET_INVALID_TRANSITION'));
      await tester.tap(find.byType(DropdownButton<TicketStatus>));
      await tester.pumpAndSettle();
      await tester.tap(find.text('Resolved').last);
      await tester.pumpAndSettle();
      expect(
        find.text('This ticket has already moved on. Pull to refresh.'),
        findsOneWidget,
      );
      expect(shownStatus(tester), TicketStatus.inProgress);
    },
  );

  testWidgets(
    'an internal note posts isInternal true and shows the Internal note label',
    (tester) async {
      await openTicket(tester, managed);
      expect(find.text('Only admins see internal notes.'), findsOneWidget);
      final base = '/api/v1/helpdesk/tickets/$hd1017';
      adapter.reply('POST $base/comments', 201, {
        'id': 'c7',
        'author': {
          'id': alex.id,
          'fullName': 'Alex Morgan',
          'jobTitle': null,
          'avatarUrl': null,
        },
        'body': 'Checked the directory sync',
        'isInternal': true,
        'createdAt': '2026-12-20T08:00:00.000Z',
      });
      await tester.tap(find.widgetWithText(SwitchListTile, 'Internal note'));
      await tester.enterText(
        find.widgetWithText(TextField, 'Add a comment'),
        'Checked the directory sync',
      );
      await tester.pump();
      await tester.tap(find.text('Send'));
      await tester.pumpAndSettle();
      expect(adapter.seen('POST $base/comments').single.data, {
        'body': 'Checked the directory sync',
        'isInternal': true,
      });
      expect(find.text('Checked the directory sync'), findsOneWidget);
      expect(find.text('Internal note'), findsNWidgets(2));
    },
  );
}
