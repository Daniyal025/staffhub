import 'package:flutter_test/flutter_test.dart';
import 'package:material_ui/material_ui.dart';
import 'package:staffhub_mobile/app/routes.dart';
import 'package:staffhub_mobile/core/platform/file_picker_service.dart';
import 'package:staffhub_mobile/features/auth/auth_controller.dart';

import '../../support/contracts.dart';
import '../../support/fake_adapter.dart';
import '../../support/fake_auth.dart';
import '../../support/files.dart';
import '../../support/signed_in_api.dart';
import '../../support/test_app.dart';
import '../../support/tickets.dart';

void main() {
  late FakeAdapter adapter;
  late FakeFilePicker picker;
  const newId = '0b5b4e57-1f43-4d44-9d6c-4a0f3a1b2c3d';
  final raised = ticketJson(
    also: {
      'id': newId,
      'reference': 'HD-1042',
      'subject': 'Printer on ward 3 is jammed',
      'status': 'open',
      'assignee': null,
      'isOverdue': false,
      'description': 'It shows error E-201.',
    },
  );

  Future<void> openForm(WidgetTester tester) async {
    tester.view
      ..physicalSize = const Size(800, 2000)
      ..devicePixelRatio = 1;
    addTearDown(tester.view.reset);
    adapter = FakeAdapter();
    picker = FakeFilePicker();
    replySignedInBasics(adapter);
    replyHelpdesk(adapter);
    replyTicket(adapter, raised);
    adapter
      ..reply(
        'GET /api/v1/helpdesk/categories',
        200,
        contract('helpdesk-categories'),
      )
      ..reply('POST /api/v1/helpdesk/tickets', 201, raised);
    await pumpStaffHub(
      tester,
      auth: const AuthSignedIn(samSession),
      adapter: adapter,
      overrides: [filePickerServiceProvider.overrideWithValue(picker)],
    );
    routerOf(tester).go(Routes.helpdesk);
    await tester.pumpAndSettle();
    await tester.tap(find.text('New ticket'));
    await tester.pumpAndSettle();
    expect(locationOf(tester), Routes.newTicket);
  }

  Finder raise() => find.widgetWithText(FilledButton, 'Raise ticket');

  bool enabled(WidgetTester tester) =>
      tester.widget<FilledButton>(raise()).onPressed != null;

  Future<void> fillIn(WidgetTester tester) async {
    await tester.tap(find.text('Category'));
    await tester.pumpAndSettle();
    await tester.tap(find.text('Facilities').last);
    await tester.pumpAndSettle();
    await tester.enterText(
      find.widgetWithText(TextField, 'Subject'),
      'Printer on ward 3 is jammed',
    );
    await tester.enterText(
      find.widgetWithText(TextField, 'Describe the problem'),
      'It shows error E-201.',
    );
    await tester.pump();
  }

  testWidgets(
    'Raise ticket is disabled until category, subject and description are '
    'filled',
    (tester) async {
      await openForm(tester);
      expect(
        find.text(
          'Urgent: within 4 hours. High: 1 day. Medium: 3 days. Low: 5 days.',
        ),
        findsOneWidget,
      );
      expect(enabled(tester), isFalse);
      await tester.enterText(find.widgetWithText(TextField, 'Subject'), 'x');
      await tester.pump();
      expect(enabled(tester), isFalse);
      await fillIn(tester);
      expect(enabled(tester), isTrue);
    },
  );

  testWidgets('raising without a file opens the new ticket', (tester) async {
    await openForm(tester);
    await fillIn(tester);
    await tester.tap(raise());
    await tester.pumpAndSettle();
    expect(adapter.seen('POST /api/v1/helpdesk/tickets').single.data, {
      'categoryId': 'f99b65d7-1a6f-40fb-9f0b-7df45a7ca22e',
      'priority': 'medium',
      'subject': 'Printer on ward 3 is jammed',
      'description': 'It shows error E-201.',
    });
    expect(locationOf(tester), Routes.ticketPath(newId));
    expect(find.text('Ticket HD-1042 raised.'), findsOneWidget);
    expect(
      adapter.count('POST /api/v1/helpdesk/tickets/$newId/attachments'),
      0,
    );
  });

  testWidgets('a double tap raises one ticket', (tester) async {
    await openForm(tester);
    adapter.on(
      'POST /api/v1/helpdesk/tickets',
      (_) => FakeReply(
        201,
        body: raised,
        delay: const Duration(milliseconds: 200),
      ),
    );
    await fillIn(tester);
    await tester.tap(raise());
    await tester.pump();
    await tester.tap(raise(), warnIfMissed: false);
    await tester.pumpAndSettle();
    expect(adapter.count('POST /api/v1/helpdesk/tickets'), 1);
  });

  testWidgets('a chosen file shows its name and size, and can be removed', (
    tester,
  ) async {
    await openForm(tester);
    picker.next = screenshotPng;
    await tester.tap(find.text('Add a file'));
    await tester.pumpAndSettle();
    expect(find.text('screenshot.png'), findsOneWidget);
    expect(find.text('2.4 MB'), findsOneWidget);
    await tester.tap(find.text('Remove'));
    await tester.pumpAndSettle();
    expect(find.text('screenshot.png'), findsNothing);
  });

  testWidgets('a 413 FILE_TOO_LARGE on the upload still opens the ticket and '
      "says the file didn't upload, and no second ticket is created", (
    tester,
  ) async {
    await openForm(tester);
    adapter.reply(
      'POST /api/v1/helpdesk/tickets/$newId/attachments',
      413,
      problem(413, 'FILE_TOO_LARGE'),
    );
    picker.next = screenshotPng;
    await tester.tap(find.text('Add a file'));
    await tester.pumpAndSettle();
    await fillIn(tester);
    await tester.tap(raise());
    await tester.pumpAndSettle();
    expect(adapter.count('POST /api/v1/helpdesk/tickets'), 1);
    expect(
      adapter.count('POST /api/v1/helpdesk/tickets/$newId/attachments'),
      1,
    );
    expect(locationOf(tester), Routes.ticketPath(newId));
    expect(
      find.text(
        "Ticket HD-1042 raised, but the file didn't upload: That file is too "
        'big. The limit is 20 MB (1 MB in a demo).',
      ),
      findsOneWidget,
    );
    expect(find.text('Add a file'), findsOneWidget);
  });

  testWidgets('the upload sends the file once the ticket exists', (
    tester,
  ) async {
    await openForm(tester);
    adapter.reply(
      'POST /api/v1/helpdesk/tickets/$newId/attachments',
      201,
      attachmentJson(),
    );
    picker.next = screenshotPng;
    await tester.tap(find.text('Add a file'));
    await tester.pumpAndSettle();
    await fillIn(tester);
    await tester.tap(raise());
    await tester.pumpAndSettle();
    expect(
      adapter.count('POST /api/v1/helpdesk/tickets/$newId/attachments'),
      1,
    );
    expect(find.text('Ticket HD-1042 raised.'), findsOneWidget);
  });
}
