import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:material_ui/material_ui.dart';
import 'package:staffhub_mobile/app/routes.dart';
import 'package:staffhub_mobile/features/auth/auth_controller.dart';
import 'package:staffhub_mobile/features/demo/bot_check/bot_check_view.dart';

import '../../support/fake_adapter.dart';
import '../../support/fakes.dart';
import '../../support/layout.dart';
import '../../support/test_app.dart';

Map<String, Object?> sandboxAnswer() => {
  ...sessionBody(role: 'owner', refresh: 'demo-refresh'),
  'workspace': {
    'slug': 'demo-ab12cd34',
    'name': 'Demo Organisation',
    'expiresAt': '2026-12-17T10:00:00.000Z',
  },
};

void main() {
  late FakeAdapter adapter;
  late MemoryTokenStore tokens;
  late MemoryWorkspacePrefs workspaces;

  Future<void> openDemo(WidgetTester tester) async {
    adapter = FakeAdapter();
    tokens = MemoryTokenStore();
    workspaces = MemoryWorkspacePrefs();
    await pumpStaffHub(
      tester,
      auth: const AuthSignedOut(),
      adapter: adapter,
      tokens: tokens,
      workspaces: workspaces,
      overrides: [
        botCheckViewBuilderProvider.overrideWithValue(
          ({required pageUrl, required onToken, required onFailed}) =>
              TextButton(
                onPressed: () => onToken('tok'),
                child: const Text('Pass bot check'),
              ),
        ),
      ],
    );
    routerOf(tester).go(Routes.demo);
    await tester.pumpAndSettle();
  }

  AuthState authOf(WidgetTester tester) =>
      ProviderScope.containerOf(tester.element(find.byType(Navigator).first))
          .read(authControllerProvider);

  testWidgets('explains the demo before the bot check', (tester) async {
    await openDemo(tester);
    expect(find.text('Try a demo'), findsWidgets);
    expect(
      find.text(
        "You'll get your own demo workspace with sample people and content, "
        'signed in as its admin. It closes after 24 hours.',
      ),
      findsOneWidget,
    );
  });

  testWidgets('a passed bot check starts a demo session', (tester) async {
    await openDemo(tester);
    adapter.reply('POST /api/v1/sandboxes', 201, sandboxAnswer());
    await tester.tap(find.text('Pass bot check'));
    await tester.pumpAndSettle();
    final request = adapter.seen('POST /api/v1/sandboxes').single;
    expect(request.data, {'turnstileToken': 'tok'});
    expect(request.headers['X-Client-Type'], 'mobile');
    expect(tokens.token, 'demo-refresh');
    final auth = authOf(tester);
    expect(auth, isA<AuthSignedIn>());
    final session = (auth as AuthSignedIn).session;
    expect(session.workspaceSlug, 'demo-ab12cd34');
    expect(session.isDemo, isTrue);
    expect(workspaces.workspace, isNull);
    expect(locationOf(tester), Routes.home);
  });

  testWidgets('shows that the demo is being set up', (tester) async {
    await openDemo(tester);
    adapter.on(
      'POST /api/v1/sandboxes',
      (_) => FakeReply(
        201,
        body: sandboxAnswer(),
        delay: const Duration(milliseconds: 200),
      ),
    );
    await tester.tap(find.text('Pass bot check'));
    await tester.pump(const Duration(milliseconds: 50));
    expect(find.text('Setting up your demo…'), findsOneWidget);
    await tester.pumpAndSettle();
  });

  testWidgets('too many demos says so and Try again shows the bot check', (
    tester,
  ) async {
    await openDemo(tester);
    adapter.reply(
      'POST /api/v1/sandboxes',
      503,
      problem(503, 'SANDBOX_CAPACITY'),
    );
    await tester.tap(find.text('Pass bot check'));
    await tester.pumpAndSettle();
    expect(
      find.text(
        'Too many demos are running right now. Try again in a few minutes.',
      ),
      findsOneWidget,
    );
    expect(find.text('Pass bot check'), findsNothing);
    await tester.tap(find.text('Try again'));
    await tester.pumpAndSettle();
    expect(find.text('Pass bot check'), findsOneWidget);
    expect(authOf(tester), const AuthSignedOut());
  });

  testWidgets('at text scale 2.0 on a 640x360 landscape screen the demo '
      'can be scrolled to the bot check', (tester) async {
    useCrampedLandscape(tester);
    await openDemo(tester);
    await scrollTo(tester, find.text('Pass bot check'));
  });

  testWidgets('the back button is announced as Back once', (tester) async {
    final semantics = tester.ensureSemantics();
    await openDemo(tester);
    expect(tester.getSemantics(find.byType(BackButton)).label, 'Back');
    semantics.dispose();
  });
}
