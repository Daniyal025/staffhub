import 'dart:ui' show CheckedState, Tristate;

import 'package:flutter_test/flutter_test.dart';
import 'package:material_ui/material_ui.dart';
import 'package:staffhub_mobile/app/routes.dart';
import 'package:staffhub_mobile/core/api/session_end_reason.dart';
import 'package:staffhub_mobile/core/storage/theme_prefs.dart';
import 'package:staffhub_mobile/features/auth/auth_controller.dart';
import 'package:staffhub_mobile/features/auth/models/public_user.dart';
import 'package:staffhub_mobile/features/auth/models/session.dart';

import '../../support/contracts.dart';
import '../../support/fake_adapter.dart';
import '../../support/fake_auth.dart';
import '../../support/fakes.dart';
import '../../support/signed_in_api.dart';
import '../../support/test_app.dart';

void main() {
  late FakeAdapter adapter;
  late MemoryTokenStore tokens;
  late MemoryThemePrefs theme;
  late FakeAuthController auth;

  Future<void> openProfile(
    WidgetTester tester, {
    Session session = samSession,
    Map<String, Object?>? organization,
  }) async {
    tester.view
      ..physicalSize = const Size(800, 2000)
      ..devicePixelRatio = 1;
    addTearDown(tester.view.reset);
    adapter = FakeAdapter();
    tokens = MemoryTokenStore('refresh-1');
    theme = MemoryThemePrefs();
    replySignedInBasics(adapter, organization: organization);
    auth = await pumpStaffHub(
      tester,
      auth: AuthSignedIn(session),
      adapter: adapter,
      tokens: tokens,
      theme: theme,
      remembered: acme,
    );
    await tester.tap(find.byTooltip('Your profile'));
    await tester.pumpAndSettle();
    expect(locationOf(tester), Routes.profile);
  }

  Future<void> deleteWith(WidgetTester tester, String password) async {
    await tester.tap(find.text('Delete my account'));
    await tester.pumpAndSettle();
    await tester.enterText(
      find.descendant(
        of: find.byType(AlertDialog),
        matching: find.byType(TextField),
      ),
      password,
    );
    await tester.tap(
      find.descendant(
        of: find.byType(AlertDialog),
        matching: find.text('Delete my account'),
      ),
    );
    await tester.pumpAndSettle();
  }

  testWidgets('shows who is signed in', (tester) async {
    await openProfile(tester);
    expect(find.text('Sam Rivera'), findsOneWidget);
    expect(find.text('employee@staffhub.test'), findsOneWidget);
    expect(find.text('Employee'), findsOneWidget);
  });

  testWidgets('section titles are headings on their own, actions are buttons', (
    tester,
  ) async {
    final semantics = tester.ensureSemantics();
    await openProfile(tester);
    final account = tester.getSemantics(find.text('Account'));
    expect(account.label, 'Account');
    expect(account.flagsCollection.isHeader, isTrue);
    expect(account.childrenCount, 0);
    expect(
      tester.getSemantics(find.text('Sign out')).flagsCollection.isButton,
      isTrue,
    );
    final role = tester.getSemantics(find.text('Employee'));
    expect(role.flagsCollection.isChecked, CheckedState.none);
    expect(role.flagsCollection.isSelected, Tristate.none);
    semantics.dispose();
  });

  testWidgets('choosing Dark stores it and darkens the app', (tester) async {
    await openProfile(tester);
    await tester.tap(find.text('Dark'));
    await tester.pumpAndSettle();
    expect(theme.choice, AppThemeChoice.dark);
    expect(
      tester.widget<MaterialApp>(find.byType(MaterialApp)).themeMode,
      ThemeMode.dark,
    );
  });

  testWidgets('Sign out on all devices asks first', (tester) async {
    await openProfile(tester);
    adapter.reply('POST /api/v1/auth/logout-all', 204);
    await tester.tap(find.text('Sign out on all devices'));
    await tester.pumpAndSettle();
    expect(find.text('Sign out on all devices?'), findsOneWidget);
    await tester.tap(find.text('Sign out everywhere'));
    await tester.pumpAndSettle();
    expect(adapter.count('POST /api/v1/auth/logout-all'), 1);
    expect(tokens.token, isNull);
    expect(locationOf(tester), Routes.login);
  });

  testWidgets('a wrong password keeps the delete dialog open', (tester) async {
    await openProfile(tester);
    adapter.reply('DELETE /api/v1/me', 400, problem(400, 'PASSWORD_INCORRECT'));
    await deleteWith(tester, 'wrong');
    expect(adapter.seen('DELETE /api/v1/me').single.data, {
      'password': 'wrong',
    });
    expect(find.text("That password isn't right."), findsOneWidget);
    expect(find.byType(AlertDialog), findsOneWidget);
  });

  testWidgets('an owner is told to transfer first', (tester) async {
    await openProfile(tester);
    adapter.reply(
      'DELETE /api/v1/me',
      409,
      problem(409, 'OWNER_MUST_TRANSFER'),
    );
    await deleteWith(tester, 'secret');
    expect(
      find.text(
        'Transfer ownership to another admin before deleting your account.',
      ),
      findsOneWidget,
    );
  });

  testWidgets('a deleted account lands on sign-in saying so', (tester) async {
    await openProfile(tester);
    adapter.reply('DELETE /api/v1/me', 204);
    await deleteWith(tester, 'secret');
    expect(locationOf(tester), Routes.login);
    expect(find.text('Your account has been deleted.'), findsOneWidget);
    expect(auth.endedWith, SessionEndReason.deleted);
  });

  testWidgets('in a demo, the owner can switch to the employee view', (
    tester,
  ) async {
    const owner = PublicUser(
      id: '31432d75-855c-476a-a195-cc02b3440fea',
      email: 'admin@staffhub.test',
      fullName: 'Alex Morgan',
      role: UserRole.owner,
    );
    await openProfile(
      tester,
      session: const Session(
        user: owner,
        workspaceSlug: 'demo-ab12cd34',
        isDemo: true,
      ),
      organization: {
        ...contract('organization'),
        'isSandbox': true,
        'expiresAt': DateTime.now()
            .add(const Duration(hours: 5))
            .toUtc()
            .toIso8601String(),
      },
    );
    adapter.reply(
      'POST /api/v1/sandbox/persona',
      200,
      sessionBody(refresh: 'persona-refresh'),
    );
    await tester.tap(find.text('Switch to employee view'));
    await tester.pumpAndSettle();
    expect(adapter.seen('POST /api/v1/sandbox/persona').single.data, {
      'persona': 'employee',
    });
    expect(tokens.token, 'persona-refresh');
    expect(find.text('Sam Rivera'), findsOneWidget);
    expect(find.text('Switch to admin view'), findsOneWidget);
  });

  testWidgets('the persona switch button semantics contain no heading', (
    tester,
  ) async {
    final semantics = tester.ensureSemantics();
    const owner = PublicUser(
      id: '31432d75-855c-476a-a195-cc02b3440fea',
      email: 'admin@staffhub.test',
      fullName: 'Alex Morgan',
      role: UserRole.owner,
    );
    await openProfile(
      tester,
      session: const Session(
        user: owner,
        workspaceSlug: 'demo-ab12cd34',
        isDemo: true,
      ),
    );
    final button = tester.getSemantics(find.text('Switch to employee view'));
    expect(button.flagsCollection.isHeader, isFalse);
    expect(button.label, isNot(contains('Demo')));
    final heading = tester.getSemantics(find.text('Demo'));
    expect(heading.flagsCollection.isHeader, isTrue);
    expect(heading.childrenCount, 0);
    semantics.dispose();
  });
}
