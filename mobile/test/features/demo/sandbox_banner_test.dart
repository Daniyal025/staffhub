import 'package:flutter_test/flutter_test.dart';
import 'package:staffhub_mobile/core/clock/clock.dart';
import 'package:staffhub_mobile/features/demo/ui/sandbox_banner.dart';
import 'package:staffhub_mobile/features/organization/models/organization.dart';
import 'package:staffhub_mobile/features/organization/organization_provider.dart';

import '../../support/fakes.dart';
import '../../support/pump_app.dart';

void main() {
  final now = DateTime.utc(2026, 12, 16, 10);

  Organization demoClosingAt(DateTime expiresAt) => Organization(
    id: '00000000-0000-4000-8000-000000000001',
    slug: 'demo-ab12cd34',
    name: 'Demo Organisation',
    isSandbox: true,
    expiresAt: expiresAt,
  );

  Future<void> pumpBanner(WidgetTester tester, Organization org) async {
    await pumpApp(
      tester,
      const SandboxBanner(),
      overrides: [
        clockProvider.overrideWithValue(FixedClock(now)),
        organizationProvider.overrideWith((ref) async => org),
      ],
    );
    await tester.pump();
    await tester.pump();
  }

  test('demoTimeLeft never goes below zero', () {
    expect(
      demoTimeLeft(now.add(const Duration(minutes: 5)), now),
      const Duration(minutes: 5),
    );
    expect(
      demoTimeLeft(now.subtract(const Duration(minutes: 5)), now),
      Duration.zero,
    );
  });

  testWidgets('counts hours while an hour or more is left', (tester) async {
    await pumpBanner(
      tester,
      demoClosingAt(now.add(const Duration(hours: 23, minutes: 10))),
    );
    expect(
      find.text('This is a demo workspace. It closes in 23 hours.'),
      findsOneWidget,
    );
  });

  testWidgets('counts minutes in the last hour', (tester) async {
    await pumpBanner(
      tester,
      demoClosingAt(now.add(const Duration(minutes: 40))),
    );
    expect(
      find.text('This is a demo workspace. It closes in 40 minutes.'),
      findsOneWidget,
    );
  });

  testWidgets('says when the demo has closed', (tester) async {
    await pumpBanner(
      tester,
      demoClosingAt(now.subtract(const Duration(minutes: 1))),
    );
    expect(find.text('This demo workspace has closed.'), findsOneWidget);
  });

  testWidgets('shows nothing for a real workspace', (tester) async {
    await pumpBanner(
      tester,
      const Organization(
        id: '00000000-0000-4000-8000-000000000001',
        slug: 'acme',
        name: 'Acme Health',
        isSandbox: false,
      ),
    );
    expect(find.textContaining('demo'), findsNothing);
  });
}
