import 'package:flutter_test/flutter_test.dart';
import 'package:material_ui/material_ui.dart';
import 'package:staffhub_mobile/app/routes.dart';
import 'package:staffhub_mobile/core/platform/file_picker_service.dart';
import 'package:staffhub_mobile/core/platform/launcher.dart';
import 'package:staffhub_mobile/features/auth/auth_controller.dart';

import '../../support/contracts.dart';
import '../../support/fake_adapter.dart';
import '../../support/fake_auth.dart';
import '../../support/fake_launcher.dart';
import '../../support/files.dart';
import '../../support/signed_in_api.dart';
import '../../support/test_app.dart';
import '../../support/tickets.dart';

void main() {
  late FakeAdapter adapter;
  late FakeLauncher launcher;
  late FakeFilePicker picker;
  final base = '/api/v1/helpdesk/tickets/$hd1017';
  final resolved = ticketJson(
    also: {
      'status': 'resolved',
      'isOverdue': false,
      'resolvedAt': '2026-12-10T09:00:00.000Z',
      'canReopen': true,
      'canClose': true,
      'canRate': true,
    },
  );

  Future<void> openTicket(
    WidgetTester tester,
    Map<String, Object?> ticket, {
    List<Map<String, Object?>> attachments = const [],
  }) async {
    tester.view
      ..physicalSize = const Size(800, 2400)
      ..devicePixelRatio = 1;
    addTearDown(tester.view.reset);
    adapter = FakeAdapter();
    launcher = FakeLauncher();
    picker = FakeFilePicker();
    replySignedInBasics(adapter);
    replyHelpdesk(adapter);
    replyTicket(adapter, ticket, attachments: attachments);
    await pumpStaffHub(
      tester,
      auth: const AuthSignedIn(samSession),
      adapter: adapter,
      overrides: [
        launcherProvider.overrideWithValue(launcher),
        filePickerServiceProvider.overrideWithValue(picker),
      ],
    );
    routerOf(tester).go(Routes.ticketPath(hd1017));
    await tester.pumpAndSettle();
  }

  testWidgets('shows the header, the assignee and the description', (
    tester,
  ) async {
    await openTicket(tester, ticketJson());
    expect(find.text('HD-1017'), findsOneWidget);
    expect(find.text('Cannot sign in to the rostering system'), findsOneWidget);
    expect(find.text('In progress'), findsOneWidget);
    expect(find.text('Overdue'), findsOneWidget);
    expect(find.textContaining('Alex Morgan'), findsWidgets);
    expect(find.textContaining('Due '), findsOneWidget);
  });

  testWidgets('an unassigned ticket says so', (tester) async {
    await openTicket(tester, ticketJson(also: {'assignee': null}));
    expect(find.text('Not assigned yet'), findsOneWidget);
  });

  testWidgets("the activity reads 'Assigned to Alex Morgan' and 'Status "
      "changed from open to in progress'", (tester) async {
    await openTicket(tester, ticketJson());
    expect(find.text('Raised'), findsOneWidget);
    expect(find.text('Assigned to Alex Morgan'), findsOneWidget);
    expect(
      find.text('Status changed from open to in progress'),
      findsOneWidget,
    );
    expect(
      find.text('Thanks for reporting this. We are looking into it.'),
      findsOneWidget,
    );
  });

  testWidgets('an internal note is labelled', (tester) async {
    tester.view
      ..physicalSize = const Size(800, 2400)
      ..devicePixelRatio = 1;
    await openTicket(tester, ticketJson());
    final note = {
      ...(contract('helpdesk-comments')['items']! as List<Object?>).first!
          as Map<String, Object?>,
      'id': 'c2',
      'body': 'Checked the directory sync',
      'isInternal': true,
    };
    adapter.reply('GET $base/comments', 200, {
      'items': [note],
    });
    routerOf(tester).go(Routes.helpdesk);
    await tester.pumpAndSettle();
    routerOf(tester).go(Routes.ticketPath(hd1017));
    await tester.pumpAndSettle();
    expect(find.text('Internal note'), findsOneWidget);
  });

  testWidgets('sending a comment posts once and shows it', (tester) async {
    await openTicket(tester, ticketJson());
    final sent = {
      ...(contract('helpdesk-comments')['items']! as List<Object?>).first!
          as Map<String, Object?>,
      'id': 'c9',
      'author': {
        'id': sam.id,
        'fullName': 'Sam Rivera',
        'jobTitle': null,
        'avatarUrl': null,
      },
      'body': 'Still broken this morning',
      'createdAt': '2026-12-20T08:00:00.000Z',
    };
    adapter.on(
      'POST $base/comments',
      (_) =>
          FakeReply(201, body: sent, delay: const Duration(milliseconds: 200)),
    );
    await tester.enterText(
      find.widgetWithText(TextField, 'Add a comment'),
      'Still broken this morning',
    );
    await tester.pump();
    await tester.tap(find.text('Send'));
    await tester.pump();
    await tester.tap(find.text('Send'), warnIfMissed: false);
    await tester.pumpAndSettle();
    expect(adapter.count('POST $base/comments'), 1);
    expect(find.text('Still broken this morning'), findsOneWidget);
    final field = tester.widget<TextField>(
      find.widgetWithText(TextField, 'Add a comment'),
    );
    expect(field.controller?.text, isEmpty);
  });

  testWidgets('a 409 TICKET_CLOSED on comment shows the closed wording', (
    tester,
  ) async {
    await openTicket(tester, ticketJson());
    adapter.reply('POST $base/comments', 409, problem(409, 'TICKET_CLOSED'));
    await tester.enterText(
      find.widgetWithText(TextField, 'Add a comment'),
      'Hello?',
    );
    await tester.pump();
    await tester.tap(find.text('Send'));
    await tester.pumpAndSettle();
    expect(
      find.text(
        'This ticket is closed. Raise a new one if you still need help.',
      ),
      findsOneWidget,
    );
  });

  testWidgets('a resolved ticket offers Reopen and Close', (tester) async {
    await openTicket(tester, resolved);
    expect(find.text('Reopen'), findsOneWidget);
    expect(find.text('Close'), findsOneWidget);
    adapter.reply('POST $base/reopen', 200, ticketJson());
    await tester.tap(find.text('Reopen'));
    await tester.pumpAndSettle();
    expect(adapter.count('POST $base/reopen'), 1);
  });

  testWidgets("rating 4 posts once and shows 'You rated this 4 out of 5.'", (
    tester,
  ) async {
    await openTicket(tester, resolved);
    expect(find.text('How did we do?'), findsOneWidget);
    final rated = {
      ...resolved,
      'satisfaction': 4,
      'ratedAt': '2026-12-11T09:00:00.000Z',
      'canRate': false,
    };
    adapter.on('POST $base/rating', (_) {
      adapter.reply('GET $base', 200, rated);
      return FakeReply(
        200,
        body: rated,
        delay: const Duration(milliseconds: 200),
      );
    });
    await tester.tap(find.byTooltip('Rate 4 out of 5'));
    await tester.pump();
    await tester.tap(find.byTooltip('Rate 4 out of 5'), warnIfMissed: false);
    await tester.pumpAndSettle();
    expect(adapter.count('POST $base/rating'), 1);
    expect(adapter.seen('POST $base/rating').single.data, {'rating': 4});
    expect(find.text('You rated this 4 out of 5.'), findsOneWidget);
    expect(find.byTooltip('Rate 4 out of 5'), findsNothing);
  });

  testWidgets(
    'tapping an attachment re-fetches the list and opens the fresh link',
    (tester) async {
      await openTicket(tester, ticketJson(), attachments: [attachmentJson()]);
      expect(find.text('screenshot.png'), findsOneWidget);
      expect(find.text('2.4 MB'), findsOneWidget);
      adapter.reply('GET $base/attachments', 200, {
        'items': [
          attachmentJson(
            downloadUrl: 'http://localhost:4000/files/a1?sig=fresh',
          ),
        ],
      });
      await tester.tap(find.text('screenshot.png'));
      await tester.pumpAndSettle();
      expect(adapter.count('GET $base/attachments'), 2);
      expect(launcher.opened, [
        Uri.parse('http://localhost:4000/files/a1?sig=fresh'),
      ]);
    },
  );

  testWidgets('Add a file on the ticket uploads and lists it', (tester) async {
    await openTicket(tester, ticketJson());
    adapter.reply('POST $base/attachments', 201, attachmentJson());
    picker.next = screenshotPng;
    await tester.tap(find.text('Add a file'));
    await tester.pumpAndSettle();
    expect(adapter.count('POST $base/attachments'), 1);
    expect(find.text('screenshot.png'), findsOneWidget);
    expect(find.text('Attachments'), findsOneWidget);
  });

  testWidgets('a 415 UNSUPPORTED_FILE_TYPE shows the type wording', (
    tester,
  ) async {
    await openTicket(tester, ticketJson());
    adapter.reply(
      'POST $base/attachments',
      415,
      problem(415, 'UNSUPPORTED_FILE_TYPE'),
    );
    picker.next = screenshotPng;
    await tester.tap(find.text('Add a file'));
    await tester.pumpAndSettle();
    expect(
      find.text(
        'Upload a PDF, Word, Excel, PowerPoint, PNG, JPEG or WebP file.',
      ),
      findsOneWidget,
    );
  });

  testWidgets('backing out of the picker sends nothing', (tester) async {
    await openTicket(tester, ticketJson());
    await tester.tap(find.text('Add a file'));
    await tester.pumpAndSettle();
    expect(picker.picks, 1);
    expect(adapter.count('POST $base/attachments'), 0);
  });
}
