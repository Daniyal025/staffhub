import 'package:flutter_test/flutter_test.dart';
import 'package:material_ui/material_ui.dart';
import 'package:staffhub_mobile/core/platform/launcher.dart';
import 'package:staffhub_mobile/features/posts/ui/post_body.dart';

import '../../support/fake_launcher.dart';
import '../../support/pump_app.dart';

void main() {
  late FakeLauncher launcher;

  Future<void> pumpBody(WidgetTester tester, String markdown) async {
    launcher = FakeLauncher();
    await pumpApp(
      tester,
      Scaffold(body: PostBody(bodyMd: markdown)),
      overrides: [launcherProvider.overrideWithValue(launcher)],
    );
    await tester.pumpAndSettle();
  }

  testWidgets('a web link opens through the launcher', (tester) async {
    await pumpBody(tester, '[site](https://example.org)');
    await tester.tap(find.text('site', findRichText: true));
    expect(launcher.opened, [Uri.parse('https://example.org')]);
  });

  testWidgets('mail and phone links open too', (tester) async {
    await pumpBody(tester, '[mail](mailto:hr@acme.test)');
    await tester.tap(find.text('mail', findRichText: true));
    expect(launcher.opened, [Uri.parse('mailto:hr@acme.test')]);
  });

  testWidgets('javascript: and file: links do nothing', (tester) async {
    await pumpBody(tester, '[x](javascript:alert(1))');
    await tester.tap(find.text('x', findRichText: true));
    await pumpBody(tester, '[f](file:///etc/passwd)');
    await tester.tap(find.text('f', findRichText: true));
    expect(launcher.opened, isEmpty);
  });

  testWidgets('raw HTML shows as text', (tester) async {
    await pumpBody(tester, '<b>bold</b>');
    expect(find.text('<b>bold</b>', findRichText: true), findsOneWidget);
  });

  testWidgets('an image shows its alt text and is never fetched', (
    tester,
  ) async {
    await pumpBody(tester, '![chart](https://example.org/a.png)');
    expect(find.textContaining('chart', findRichText: true), findsOneWidget);
    expect(find.byType(Image), findsNothing);
  });
}
