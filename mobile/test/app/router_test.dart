import 'package:flutter_test/flutter_test.dart';
import 'package:staffhub_mobile/app/start_screen.dart';
import 'package:staffhub_mobile/core/storage/workspace_prefs.dart';
import 'package:staffhub_mobile/features/auth/auth_controller.dart';
import 'package:staffhub_mobile/features/auth/ui/welcome_screen.dart';

import '../support/fake_auth.dart';
import '../support/test_app.dart';

void main() {
  testWidgets('restoring shows the start screen', (tester) async {
    final auth = await pumpStaffHub(tester, auth: const AuthRestoring());
    expect(find.byType(StartScreen), findsOneWidget);
    expect(auth.restores, 1);
  });

  testWidgets('signed out with no remembered workspace shows welcome', (
    tester,
  ) async {
    final auth = await pumpStaffHub(tester, auth: const AuthRestoring());
    auth.set(const AuthSignedOut());
    await tester.pumpAndSettle();
    expect(find.byType(WelcomeScreen), findsOneWidget);
  });

  testWidgets('signed out with a remembered workspace opens sign-in', (
    tester,
  ) async {
    final auth = await pumpStaffHub(
      tester,
      auth: const AuthRestoring(),
      remembered: const RememberedWorkspace(slug: 'acme', name: 'Acme'),
    );
    auth.set(const AuthSignedOut());
    await tester.pumpAndSettle();
    expect(locationOf(tester), '/login');
  });

  testWidgets('signed in on a public page goes home', (tester) async {
    final auth = await pumpStaffHub(tester, auth: const AuthSignedOut());
    expect(locationOf(tester), '/welcome');
    auth.set(const AuthSignedIn(samSession));
    await tester.pumpAndSettle();
    expect(locationOf(tester), '/home');
  });

  testWidgets('an unknown page says so', (tester) async {
    await pumpStaffHub(tester, auth: const AuthSignedIn(samSession));
    routerOf(tester).go('/nowhere');
    await tester.pumpAndSettle();
    expect(find.text('Page not found'), findsOneWidget);
    await tester.tap(find.text('Go home'));
    await tester.pumpAndSettle();
    expect(locationOf(tester), '/home');
  });

  testWidgets('a signed-out reload of /news/p1 lands on /news/p1 after '
      'restore', (tester) async {
    final auth = await pumpStaffHub(tester, auth: const AuthRestoring());
    routerOf(tester).go('/news/p1');
    // The start screen spins until the session is known: pump, don't settle.
    await tester.pump();
    expect(routerOf(tester).state.uri.toString(), '/start?from=%2Fnews%2Fp1');
    auth.set(const AuthSignedIn(samSession));
    await tester.pumpAndSettle();
    expect(locationOf(tester), '/news/p1');
  });

  testWidgets('an unknown from is ignored', (tester) async {
    final auth = await pumpStaffHub(tester, auth: const AuthRestoring());
    routerOf(tester).go('/start?from=https%3A%2F%2Fevil.test%2F');
    await tester.pump();
    auth.set(const AuthSignedIn(samSession));
    await tester.pumpAndSettle();
    expect(locationOf(tester), '/home');
  });
}
