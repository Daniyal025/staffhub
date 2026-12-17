import 'package:flutter_test/flutter_test.dart';
import 'package:staffhub_mobile/core/platform/launcher.dart';
import 'package:staffhub_mobile/features/auth/auth_controller.dart';

import '../../support/contracts.dart';
import '../../support/fake_adapter.dart';
import '../../support/fake_auth.dart';
import '../../support/fake_launcher.dart';
import '../../support/signed_in_api.dart';
import '../../support/test_app.dart';

void main() {
  late FakeAdapter adapter;
  late FakeLauncher launcher;
  const aikoId = '72fcff04-6f2e-4589-9a9e-222b69657d49';
  const amaraId = '941ae404-706f-4894-8fa3-c8bb945de8cd';

  Map<String, Object?> aiko({Map<String, Object?> also = const {}}) {
    final row = (contract('directory')['items']! as List<Object?>).first!;
    return {
      ...row as Map<String, Object?>,
      'hiredOn': '2021-04-01',
      'manager': {
        'id': '31432d75-855c-476a-a195-cc02b3440fea',
        'fullName': 'Alex Morgan',
        'jobTitle': 'Intranet Administrator',
        'avatarUrl': null,
      },
      'directReports': [
        {
          'id': amaraId,
          'fullName': 'Amara Tanaka',
          'jobTitle': 'Recruitment Manager',
          'avatarUrl': null,
        },
      ],
      ...also,
    };
  }

  Future<void> openAiko(
    WidgetTester tester, {
    Map<String, Object?> also = const {},
  }) async {
    adapter = FakeAdapter();
    launcher = FakeLauncher();
    replySignedInBasics(adapter);
    adapter
      ..reply('GET /api/v1/directory/$aikoId', 200, aiko(also: also))
      ..reply('GET /api/v1/directory/$amaraId', 200, {
        ...aiko(),
        'id': amaraId,
        'fullName': 'Amara Tanaka',
        'directReports': <Object?>[],
      });
    await pumpStaffHub(
      tester,
      auth: const AuthSignedIn(samSession),
      adapter: adapter,
      overrides: [launcherProvider.overrideWithValue(launcher)],
    );
    routerOf(tester).go('/directory/$aikoId');
    await tester.pumpAndSettle();
  }

  testWidgets('Email opens the mail app', (tester) async {
    await openAiko(tester);
    await tester.tap(find.text('aiko.sandoval@staffhub.test'));
    expect(launcher.opened, [Uri.parse('mailto:aiko.sandoval@staffhub.test')]);
  });

  testWidgets('Phone opens the dialler', (tester) async {
    await openAiko(tester);
    await tester.tap(find.text('+1 555 0142'));
    expect(launcher.opened, [Uri.parse('tel:+15550142')]);
    expect(find.text('Extension'), findsOneWidget);
    expect(find.text('Admin Building, Floor 1'), findsOneWidget);
  });

  testWidgets('no phone, no Phone row', (tester) async {
    await openAiko(tester, also: {'phone': null});
    expect(find.text('Phone'), findsNothing);
    expect(find.text('Email'), findsOneWidget);
  });

  testWidgets('a direct report opens their profile', (tester) async {
    await openAiko(tester);
    await tester.scrollUntilVisible(find.text('Amara Tanaka'), 200);
    expect(find.text('Manager'), findsOneWidget);
    expect(find.text('Direct reports'), findsOneWidget);
    await tester.tap(find.text('Amara Tanaka'));
    await tester.pumpAndSettle();
    expect(locationOf(tester), '/directory/$amaraId');
    expect(adapter.count('GET /api/v1/directory/$amaraId'), 1);
  });
}
