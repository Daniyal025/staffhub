import 'package:flutter_test/flutter_test.dart';
import 'package:staffhub_mobile/app/start_screen.dart';
import 'package:staffhub_mobile/features/auth/auth_controller.dart';

import '../support/fake_auth.dart';
import '../support/pump_app.dart';

void main() {
  testWidgets('after 3 s still restoring, explains that the server is '
      'waking', (tester) async {
    await pumpApp(
      tester,
      const StartScreen(),
      overrides: [
        authControllerProvider.overrideWith(
          () => FakeAuthController(const AuthRestoring()),
        ),
      ],
    );
    expect(find.text('Waking the server'), findsNothing);
    await tester.pump(const Duration(seconds: 3));
    expect(find.text('Waking the server'), findsOneWidget);
    expect(
      find.text(
        'The free server sleeps when no one has used it for a while. The '
        'first visit can take up to a minute.',
      ),
      findsOneWidget,
    );
  });

  testWidgets('unreachable shows the network message and Try again '
      'restores', (tester) async {
    final auth = FakeAuthController(const AuthUnreachable());
    await pumpApp(
      tester,
      const StartScreen(),
      overrides: [authControllerProvider.overrideWith(() => auth)],
    );
    expect(
      find.text("Can't reach StaffHub. Check your connection and try again."),
      findsOneWidget,
    );
    await tester.tap(find.text('Try again'));
    expect(auth.restores, 1);
  });
}
