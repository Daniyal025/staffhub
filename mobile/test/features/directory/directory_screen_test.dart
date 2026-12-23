import 'package:flutter_test/flutter_test.dart';
import 'package:material_ui/material_ui.dart';
import 'package:staffhub_mobile/app/routes.dart';
import 'package:staffhub_mobile/features/auth/auth_controller.dart';

import '../../support/contracts.dart';
import '../../support/fake_adapter.dart';
import '../../support/fake_auth.dart';
import '../../support/layout.dart';
import '../../support/people.dart';
import '../../support/signed_in_api.dart';
import '../../support/test_app.dart';

void main() {
  late FakeAdapter adapter;

  Iterable<Map<String, String>> directoryQueries() =>
      adapter.seen('GET /api/v1/directory').map((r) => r.uri.queryParameters);

  Future<void> openDirectory(
    WidgetTester tester,
    FakeReply Function(Map<String, String> query) answer,
  ) async {
    adapter = FakeAdapter();
    replySignedInBasics(adapter);
    adapter
      ..reply('GET /api/v1/departments', 200, contract('departments'))
      ..on(
        'GET /api/v1/directory',
        (options) => answer(options.uri.queryParameters),
      );
    await pumpStaffHub(
      tester,
      auth: const AuthSignedIn(samSession),
      adapter: adapter,
    );
    routerOf(tester).go(Routes.directory);
    await tester.pumpAndSettle();
  }

  FakeReply twoPeople(Map<String, String> query) =>
      FakeReply(200, body: peoplePage([personRow(1), personRow(2)]));

  testWidgets('lists people with their job and department', (tester) async {
    await openDirectory(tester, twoPeople);
    expect(find.text('Person 1'), findsOneWidget);
    expect(find.text('Support Technician, IT Services'), findsWidgets);
  });

  testWidgets('a search waits for typing to pause', (tester) async {
    await openDirectory(tester, twoPeople);
    final field = find.widgetWithText(TextField, 'Search people');
    await tester.enterText(field, 's');
    await tester.pump(const Duration(milliseconds: 100));
    await tester.enterText(field, 'sam');
    await tester.pump(const Duration(milliseconds: 300));
    await tester.pumpAndSettle();
    expect(
      directoryQueries().where((q) => q.containsKey('q')).map((q) => q['q']),
      ['sam'],
    );
  });

  testWidgets('choosing a department asks for it', (tester) async {
    await openDirectory(tester, twoPeople);
    await tester.tap(find.text('All departments'));
    await tester.pumpAndSettle();
    await tester.tap(find.text('Finance').last);
    await tester.pumpAndSettle();
    expect(
      directoryQueries().last['departmentId'],
      'cf32947d-0100-41f1-9cc6-2b15d7c3dbf5',
    );
  });

  testWidgets('scrolling to the end loads the next page', (tester) async {
    await openDirectory(
      tester,
      (query) => query['page'] == '1'
          ? FakeReply(
              200,
              body: peoplePage([
                for (var i = 1; i <= 20; i++) personRow(i),
              ], total: 22),
            )
          : FakeReply(
              200,
              body: peoplePage(
                [personRow(21), personRow(22)],
                page: 2,
                total: 22,
              ),
            ),
    );
    final list = mainList();
    await tester.scrollUntilVisible(
      find.text('Person 22'),
      300,
      scrollable: list,
    );
    await tester.pumpAndSettle();
    expect(find.text('Person 22'), findsOneWidget);
    expect(directoryQueries().map((q) => q['page']), ['1', '2']);
  });

  testWidgets('a search with no one offers to clear it', (tester) async {
    await openDirectory(
      tester,
      (query) => FakeReply(
        200,
        body: peoplePage(query.containsKey('q') ? [] : [personRow(1)]),
      ),
    );
    await tester.enterText(
      find.widgetWithText(TextField, 'Search people'),
      'zzz',
    );
    await tester.pump(const Duration(milliseconds: 300));
    await tester.pumpAndSettle();
    expect(find.text('No one matches your search.'), findsOneWidget);
    await tester.tap(find.text('Clear the search'));
    await tester.pumpAndSettle();
    expect(find.text('Person 1'), findsOneWidget);
  });

  testWidgets('the directory search stops at 100 characters', (tester) async {
    await openDirectory(tester, twoPeople);
    final field = find.widgetWithText(TextField, 'Search people');
    await tester.enterText(field, 'a' * 120);
    await tester.pump();
    expect(tester.widget<TextField>(field).controller!.text.length, 100);
    await tester.pump(const Duration(milliseconds: 400));
    await tester.pumpAndSettle();
  });

  testWidgets('at text scale 2.0 on a 640x360 landscape screen the directory '
      'can be scrolled to its last person', (tester) async {
    useCrampedLandscape(tester);
    await openDirectory(tester, twoPeople);
    await scrollTo(tester, find.text(personRow(2)['fullName']! as String));
  });
}
