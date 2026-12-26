import 'package:flutter_test/flutter_test.dart';
import 'package:material_ui/material_ui.dart';
import 'package:staffhub_mobile/app/routes.dart';
import 'package:staffhub_mobile/features/auth/auth_controller.dart';

import '../../support/fake_adapter.dart';
import '../../support/fake_auth.dart';
import '../../support/layout.dart';
import '../../support/posts.dart';
import '../../support/signed_in_api.dart';
import '../../support/test_app.dart';

void main() {
  late FakeAdapter adapter;

  Future<void> openNews(
    WidgetTester tester,
    FakeReply Function(Map<String, String> query) answer,
  ) async {
    adapter = FakeAdapter();
    replySignedInBasics(adapter);
    adapter.on(
      'GET /api/v1/posts',
      (options) => answer(options.uri.queryParameters),
    );
    await pumpStaffHub(
      tester,
      auth: const AuthSignedIn(samSession),
      adapter: adapter,
    );
    routerOf(tester).go(Routes.news);
    await tester.pumpAndSettle();
  }

  FakeReply onePage(Map<String, String> query) => FakeReply(
    200,
    body: feedPage([
      postItem(1, also: {'isPinned': true}),
      postItem(2),
    ]),
  );

  testWidgets('marks pinned posts with an icon and the word', (tester) async {
    await openNews(tester, onePage);
    expect(find.text('Post 1'), findsOneWidget);
    expect(find.text('Pinned'), findsOneWidget);
    expect(find.byIcon(Icons.push_pin_outlined), findsOneWidget);
  });

  testWidgets('choosing News asks for news only', (tester) async {
    await openNews(tester, onePage);
    await tester.tap(
      find.descendant(
        of: find.byType(SegmentedButton<String>),
        matching: find.text('News'),
      ),
    );
    await tester.pumpAndSettle();
    expect(adapter.requests.last.uri.queryParameters['kind'], 'news');
  });

  testWidgets('typing a search sends one request after 300 ms', (tester) async {
    await openNews(tester, onePage);
    final before = adapter.count('GET /api/v1/posts');
    final field = find.widgetWithText(TextField, 'Search posts');
    await tester.enterText(field, 'f');
    await tester.pump(const Duration(milliseconds: 100));
    await tester.enterText(field, 'fl');
    await tester.pump(const Duration(milliseconds: 100));
    await tester.enterText(field, 'flu');
    await tester.pump(const Duration(milliseconds: 299));
    expect(adapter.count('GET /api/v1/posts'), before);
    await tester.pump(const Duration(milliseconds: 1));
    await tester.pumpAndSettle();
    final searches = adapter
        .seen('GET /api/v1/posts')
        .where((r) => r.uri.queryParameters.containsKey('q'));
    expect(searches.map((r) => r.uri.queryParameters['q']), ['flu']);
  });

  testWidgets('scrolling to the end loads the next page, then stops', (
    tester,
  ) async {
    await openNews(
      tester,
      (query) => switch (query['page']) {
        '1' => FakeReply(
          200,
          body: feedPage([
            for (var i = 1; i <= 20; i++) postItem(i),
          ], total: 25),
        ),
        _ => FakeReply(
          200,
          body: feedPage(
            [for (var i = 21; i <= 25; i++) postItem(i)],
            page: 2,
            total: 25,
          ),
        ),
      },
    );
    final list = mainList();
    await tester.scrollUntilVisible(
      find.text('Post 20'),
      300,
      scrollable: list,
    );
    await tester.pumpAndSettle();
    await tester.scrollUntilVisible(
      find.text('Post 25'),
      300,
      scrollable: list,
    );
    await tester.pumpAndSettle();
    await tester.drag(list, const Offset(0, -2000));
    await tester.pumpAndSettle();
    final pages = adapter
        .seen('GET /api/v1/posts')
        .map((r) => r.uri.queryParameters['page'])
        .where((p) => p != '1');
    expect(pages, ['2']);
  });

  testWidgets('a search with no results offers to clear it', (tester) async {
    await openNews(
      tester,
      (query) => FakeReply(
        200,
        body: query.containsKey('q') ? feedPage([]) : feedPage([postItem(1)]),
      ),
    );
    await tester.enterText(
      find.widgetWithText(TextField, 'Search posts'),
      'zzz',
    );
    await tester.pump(const Duration(milliseconds: 300));
    await tester.pumpAndSettle();
    expect(find.text('No posts match your search.'), findsOneWidget);
    await tester.tap(find.text('Clear the search'));
    await tester.pumpAndSettle();
    expect(find.text('Post 1'), findsOneWidget);
  });

  testWidgets('the news search stops at 100 characters', (tester) async {
    await openNews(tester, onePage);
    final field = find.widgetWithText(TextField, 'Search posts');
    await tester.enterText(field, 'a' * 120);
    await tester.pump();
    expect(tester.widget<TextField>(field).controller!.text.length, 100);
    await tester.pump(const Duration(milliseconds: 400));
    await tester.pumpAndSettle();
  });

  testWidgets('at text scale 2.0 on a 640x360 landscape screen the news list '
      'can be scrolled to its last item', (tester) async {
    useCrampedLandscape(tester);
    await openNews(tester, onePage);
    await scrollTo(tester, find.text('Post 2'));
  });
}
