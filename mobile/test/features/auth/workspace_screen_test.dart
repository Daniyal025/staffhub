import 'package:flutter_test/flutter_test.dart';
import 'package:material_ui/material_ui.dart';
import 'package:staffhub_mobile/app/routes.dart';
import 'package:staffhub_mobile/features/auth/auth_controller.dart';

import '../../support/fake_adapter.dart';
import '../../support/fakes.dart';
import '../../support/test_app.dart';

void main() {
  late FakeAdapter adapter;
  late MemoryWorkspacePrefs workspaces;

  Future<void> openWorkspace(WidgetTester tester) async {
    adapter = FakeAdapter();
    workspaces = MemoryWorkspacePrefs();
    await pumpStaffHub(
      tester,
      auth: const AuthSignedOut(),
      adapter: adapter,
      workspaces: workspaces,
    );
    routerOf(tester).go(Routes.workspace);
    await tester.pumpAndSettle();
  }

  Finder field() => find.widgetWithText(TextFormField, 'Workspace name');

  testWidgets('Continue looks the workspace up and opens sign-in', (
    tester,
  ) async {
    await openWorkspace(tester);
    adapter.reply('GET /api/v1/workspaces/acme', 200, {
      'slug': 'acme',
      'name': 'Acme Health',
    });
    await tester.enterText(field(), 'Acme');
    await tester.tap(find.text('Continue'));
    await tester.pumpAndSettle();
    expect(adapter.count('GET /api/v1/workspaces/acme'), 1);
    expect(locationOf(tester), Routes.login);
    expect(workspaces.workspace, acme);
    expect(find.text('Sign in to Acme Health'), findsOneWidget);
  });

  testWidgets('an unknown workspace says so under the field', (tester) async {
    await openWorkspace(tester);
    adapter.reply(
      'GET /api/v1/workspaces/nope',
      404,
      problem(404, 'WORKSPACE_NOT_FOUND'),
    );
    await tester.enterText(field(), 'nope');
    await tester.tap(find.text('Continue'));
    await tester.pumpAndSettle();
    expect(find.text("There's no workspace with that name."), findsOneWidget);
    expect(locationOf(tester), Routes.workspace);
  });

  testWidgets('a name that is too short is refused without a request', (
    tester,
  ) async {
    await openWorkspace(tester);
    await tester.enterText(field(), 'ab');
    await tester.tap(find.text('Continue'));
    await tester.pumpAndSettle();
    expect(
      find.text('Workspace names are 3 to 32 letters, numbers and dashes.'),
      findsOneWidget,
    );
    expect(adapter.requests, isEmpty);
  });

  testWidgets('Find my workspace sends the email a list', (tester) async {
    await openWorkspace(tester);
    adapter.reply('POST /api/v1/workspaces/find', 202);
    await tester.tap(find.text('Find my workspace'));
    await tester.pumpAndSettle();
    await tester.enterText(
      find.widgetWithText(TextFormField, 'Email'),
      'sam@acme.test',
    );
    await tester.tap(find.text('Send me the list'));
    await tester.pumpAndSettle();
    expect(adapter.seen('POST /api/v1/workspaces/find').single.data, {
      'email': 'sam@acme.test',
    });
    expect(
      find.text("If that email has accounts, we've sent it a list."),
      findsOneWidget,
    );
  });
}
