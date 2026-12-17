import 'package:flutter_test/flutter_test.dart';
import 'package:material_ui/material_ui.dart';
import 'package:staffhub_mobile/app/routes.dart';
import 'package:staffhub_mobile/core/api/session_end_reason.dart';
import 'package:staffhub_mobile/features/auth/auth_controller.dart';

import '../../support/fake_adapter.dart';
import '../../support/fakes.dart';
import '../../support/test_app.dart';

void main() {
  late FakeAdapter adapter;
  late MemoryWorkspacePrefs workspaces;

  Future<void> openLogin(
    WidgetTester tester, {
    AuthState auth = const AuthSignedOut(),
  }) async {
    adapter = FakeAdapter();
    workspaces = MemoryWorkspacePrefs(acme);
    await pumpStaffHub(
      tester,
      auth: auth,
      adapter: adapter,
      workspaces: workspaces,
    );
    expect(locationOf(tester), Routes.login);
  }

  Future<void> fillIn(WidgetTester tester) async {
    await tester.enterText(
      find.widgetWithText(TextFormField, 'Email'),
      'sam@acme.test',
    );
    await tester.enterText(
      find.widgetWithText(TextFormField, 'Password'),
      'correct horse',
    );
  }

  testWidgets('names the workspace it signs in to', (tester) async {
    await openLogin(tester);
    expect(find.text('Sign in to Acme Health'), findsOneWidget);
    expect(find.text('acme'), findsOneWidget);
  });

  testWidgets('a double tap on Sign in signs in once', (tester) async {
    await openLogin(tester);
    adapter.on(
      'POST /api/v1/auth/login',
      (_) => FakeReply(
        200,
        body: sessionBody(),
        delay: const Duration(milliseconds: 50),
      ),
    );
    await fillIn(tester);
    await tester.tap(find.text('Sign in'));
    await tester.tap(find.text('Sign in'), warnIfMissed: false);
    await tester.pumpAndSettle();
    expect(adapter.count('POST /api/v1/auth/login'), 1);
    expect(adapter.seen('POST /api/v1/auth/login').single.data, {
      'workspace': 'acme',
      'email': 'sam@acme.test',
      'password': 'correct horse',
    });
    expect(locationOf(tester), Routes.home);
  });

  testWidgets('wrong credentials say so', (tester) async {
    await openLogin(tester);
    adapter.reply(
      'POST /api/v1/auth/login',
      401,
      problem(401, 'INVALID_CREDENTIALS'),
    );
    await fillIn(tester);
    await tester.tap(find.text('Sign in'));
    await tester.pumpAndSettle();
    expect(
      find.text(
        "That email and password don't match an account in this workspace.",
      ),
      findsOneWidget,
    );
    expect(locationOf(tester), Routes.login);
  });

  testWidgets('empty fields are refused without a request', (tester) async {
    await openLogin(tester);
    await tester.tap(find.text('Sign in'));
    await tester.pumpAndSettle();
    expect(find.text('Enter your email address.'), findsOneWidget);
    expect(find.text('Enter your password.'), findsOneWidget);
    expect(adapter.requests, isEmpty);
  });

  testWidgets('after the session expired, says so', (tester) async {
    await openLogin(
      tester,
      auth: const AuthSignedOut(reason: SessionEndReason.expired),
    );
    expect(find.text('Your session ended. Sign in again.'), findsOneWidget);
  });

  testWidgets('after the demo closed, says so', (tester) async {
    await openLogin(
      tester,
      auth: const AuthSignedOut(reason: SessionEndReason.demoClosed),
    );
    expect(find.text('This demo has closed.'), findsOneWidget);
  });

  testWidgets('the password can be shown and hidden', (tester) async {
    await openLogin(tester);
    EditableText password() => tester.widget<EditableText>(
      find.descendant(
        of: find.widgetWithText(TextFormField, 'Password'),
        matching: find.byType(EditableText),
      ),
    );
    expect(password().obscureText, isTrue);
    await tester.tap(find.byTooltip('Show password'));
    await tester.pump();
    expect(password().obscureText, isFalse);
    expect(find.byTooltip('Hide password'), findsOneWidget);
  });

  testWidgets('Change workspace forgets the remembered workspace', (
    tester,
  ) async {
    await openLogin(tester);
    await tester.tap(find.text('Change workspace'));
    await tester.pumpAndSettle();
    expect(workspaces.workspace, isNull);
    expect(locationOf(tester), Routes.workspace);
  });

  testWidgets('large text on a narrow screen does not overflow', (
    tester,
  ) async {
    tester.view
      ..physicalSize = const Size(320, 640)
      ..devicePixelRatio = 1;
    tester.platformDispatcher.textScaleFactorTestValue = 2;
    addTearDown(tester.view.reset);
    addTearDown(tester.platformDispatcher.clearTextScaleFactorTestValue);
    await openLogin(
      tester,
      auth: const AuthSignedOut(reason: SessionEndReason.expired),
    );
    expect(tester.takeException(), isNull);
    adapter.reply('POST /api/v1/auth/login', 200, sessionBody());
    await fillIn(tester);
    await tester.ensureVisible(find.text('Sign in'));
    await tester.pumpAndSettle();
    await tester.tap(find.text('Sign in'));
    await tester.pumpAndSettle();
    expect(tester.takeException(), isNull);
    expect(adapter.count('POST /api/v1/auth/login'), 1);
  });

  testWidgets('Forgot password sends a link for this workspace', (
    tester,
  ) async {
    await openLogin(tester);
    adapter.reply('POST /api/v1/auth/forgot-password', 202);
    await tester.tap(find.text('Forgot password?'));
    await tester.pumpAndSettle();
    final sheet = find.byType(BottomSheet);
    await tester.enterText(
      find.descendant(of: sheet, matching: find.byType(TextFormField)),
      'sam@acme.test',
    );
    await tester.tap(find.text('Send link'));
    await tester.pumpAndSettle();
    expect(adapter.seen('POST /api/v1/auth/forgot-password').single.data, {
      'workspace': 'acme',
      'email': 'sam@acme.test',
    });
    expect(
      find.text(
        "If that email has an account in this workspace, we've sent it a "
        'link to set a new password.',
      ),
      findsOneWidget,
    );
  });
}
