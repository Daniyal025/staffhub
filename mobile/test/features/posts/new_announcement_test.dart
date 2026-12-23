import 'package:flutter_test/flutter_test.dart';
import 'package:material_ui/material_ui.dart';
import 'package:staffhub_mobile/app/routes.dart';
import 'package:staffhub_mobile/features/auth/auth_controller.dart';
import 'package:staffhub_mobile/features/auth/models/public_user.dart';
import 'package:staffhub_mobile/features/auth/models/session.dart';

import '../../support/contracts.dart';
import '../../support/fake_adapter.dart';
import '../../support/fake_auth.dart';
import '../../support/posts.dart';
import '../../support/signed_in_api.dart';
import '../../support/test_app.dart';

const alex = PublicUser(
  id: '31432d75-855c-476a-a195-cc02b3440fea',
  email: 'admin@staffhub.test',
  fullName: 'Alex Morgan',
  role: UserRole.admin,
);

const draftId = 'a7d1c0de-0000-4000-8000-000000000001';
const create = 'POST /api/v1/admin/posts';
const publish = 'POST /api/v1/admin/posts/$draftId/publish';

void main() {
  late FakeAdapter adapter;
  final draft = {
    ...(contract('admin-posts')['items']! as List<Object?>).first!
        as Map<String, Object?>,
    'id': draftId,
    'kind': 'announcement',
    'title': 'Fire drill on Friday',
    'status': 'draft',
    'publishedAt': null,
  };
  final facilities =
      (contract('departments')['items']! as List<Object?>).first!
          as Map<String, Object?>;

  Future<void> openNews(WidgetTester tester, Session session) async {
    tester.view
      ..physicalSize = const Size(800, 2000)
      ..devicePixelRatio = 1;
    addTearDown(tester.view.reset);
    adapter = FakeAdapter();
    replySignedInBasics(adapter);
    adapter
      ..reply('GET /api/v1/departments', 200, contract('departments'))
      ..reply(create, 201, draft)
      ..reply(publish, 200, {...draft, 'status': 'published'});
    await pumpStaffHub(tester, auth: AuthSignedIn(session), adapter: adapter);
    routerOf(tester).go(Routes.news);
    await tester.pumpAndSettle();
  }

  Future<void> openForm(WidgetTester tester) async {
    await openNews(tester, const Session(user: alex, workspaceSlug: 'acme'));
    await tester.tap(find.text('New announcement'));
    await tester.pumpAndSettle();
    expect(locationOf(tester), Routes.newAnnouncement);
    expect(find.text('You can use Markdown.'), findsOneWidget);
  }

  Finder publishButton() => find.widgetWithText(FilledButton, 'Publish');

  testWidgets('an employee sees no New announcement button', (tester) async {
    await openNews(tester, samSession);
    expect(find.text('New announcement'), findsNothing);
  });

  testWidgets('publishing posts the draft then publishes it, once, and News '
      'shows the new announcement', (tester) async {
    await openForm(tester);
    expect(tester.widget<FilledButton>(publishButton()).onPressed, isNull);
    adapter.on(
      create,
      (_) =>
          FakeReply(201, body: draft, delay: const Duration(milliseconds: 200)),
    );
    await tester.enterText(
      find.widgetWithText(TextField, 'Title'),
      'Fire drill on Friday',
    );
    await tester.enterText(
      find.widgetWithText(TextField, 'Message (optional)'),
      'Meet at the **car park**.',
    );
    await tester.pump();
    adapter.reply(
      'GET /api/v1/posts',
      200,
      feedPage([
        postItem(9, also: {'title': 'Fire drill on Friday'}),
      ]),
    );
    await tester.tap(publishButton());
    await tester.pump();
    await tester.tap(publishButton(), warnIfMissed: false);
    await tester.pumpAndSettle();
    expect(adapter.count(create), 1);
    expect(adapter.count(publish), 1);
    expect(adapter.seen(create).single.data, {
      'kind': 'announcement',
      'title': 'Fire drill on Friday',
      'bodyMd': 'Meet at the **car park**.',
      'departmentId': null,
      'isPinned': false,
      'requiresAck': false,
    });
    expect(locationOf(tester), Routes.news);
    expect(find.text('Announcement published.'), findsOneWidget);
    expect(find.text('Fire drill on Friday'), findsOneWidget);
  });

  testWidgets("Who sees it sends the department's id, Everyone sends "
      'departmentId null', (tester) async {
    await openForm(tester);
    await tester.enterText(find.widgetWithText(TextField, 'Title'), 'Hello');
    await tester.tap(find.text('Everyone'));
    await tester.pumpAndSettle();
    await tester.tap(find.text(facilities['name']! as String).last);
    await tester.pumpAndSettle();
    await tester.tap(find.text('Pin to the top'));
    await tester.tap(find.text('Ask people to acknowledge'));
    await tester.pump();
    await tester.tap(publishButton());
    await tester.pumpAndSettle();
    expect(adapter.seen(create).single.data, {
      'kind': 'announcement',
      'title': 'Hello',
      'departmentId': facilities['id'],
      'isPinned': true,
      'requiresAck': true,
    });
  });

  testWidgets('a failed publish after the draft was created shows the draft '
      'wording', (tester) async {
    await openForm(tester);
    adapter.reply(publish, 403, problem(403, 'FORBIDDEN'));
    await tester.enterText(find.widgetWithText(TextField, 'Title'), 'Hello');
    await tester.pump();
    await tester.tap(publishButton());
    await tester.pumpAndSettle();
    expect(adapter.count(create), 1);
    expect(
      find.text(
        "Saved as a draft, but it couldn't be published: You can't do that "
        'here. Publish it from the web portal.',
      ),
      findsOneWidget,
    );
  });
}
