import 'package:flutter_riverpod/misc.dart' show Override;
import 'package:flutter_test/flutter_test.dart';
import 'package:material_ui/material_ui.dart';
import 'package:staffhub_mobile/app/app.dart';
import 'package:staffhub_mobile/app/routes.dart';
import 'package:staffhub_mobile/core/clock/clock.dart';
import 'package:staffhub_mobile/core/storage/theme_prefs.dart';
import 'package:staffhub_mobile/features/auth/auth_controller.dart';
import 'package:staffhub_mobile/features/auth/models/public_user.dart';
import 'package:staffhub_mobile/features/auth/models/session.dart';
import 'package:staffhub_mobile/features/leave/ui/request_leave_screen.dart';

import '../support/contracts.dart';
import '../support/fake_adapter.dart';
import '../support/fake_auth.dart';
import '../support/fakes.dart';
import '../support/leave.dart';
import '../support/signed_in_api.dart';
import '../support/test_app.dart';
import '../support/tickets.dart';

const alex = PublicUser(
  id: '31432d75-855c-476a-a195-cc02b3440fea',
  email: 'admin@staffhub.test',
  fullName: 'Alex Morgan',
  role: UserRole.owner,
);

/// One key screen: what it answers, and how to reach it.
class _Shot {
  const new(
    this.name, {
    required this.reply,
    required this.open,
    this.session = samSession,
    this.now,
    this.overrides = const [],
  });

  final String name;
  final void Function(FakeAdapter adapter) reply;
  final Future<void> Function(WidgetTester tester) open;
  final Session session;
  final DateTime? now;
  final List<Override> overrides;
}

Future<void> _go(WidgetTester tester, String location) async {
  routerOf(tester).go(location);
  await tester.pumpAndSettle();
}

final _shots = [
  _Shot(
    'leave',
    reply: replyLeave,
    open: (tester) => _go(tester, Routes.leave),
  ),
  _Shot(
    'request_leave',
    now: DateTime(2027, 3, 1, 9),
    reply: (adapter) {
      replyLeave(adapter);
      adapter
        ..reply('GET /api/v1/leave/types', 200, contract('leave-types'))
        ..reply('GET /api/v1/leave/working-days', 200, {'workingDays': 3});
    },
    overrides: [
      dateRangePickerProvider.overrideWithValue(
        (context, {required first, required last}) async => DateTimeRange(
          start: DateTime(2027, 3, 3),
          end: DateTime(2027, 3, 5),
        ),
      ),
    ],
    open: (tester) async {
      await _go(tester, Routes.requestLeave);
      await tester.tap(find.text('Leave type'));
      await tester.pumpAndSettle();
      await tester.tap(find.text('Annual').last);
      await tester.pumpAndSettle();
      await tester.tap(find.text('Choose dates'));
      await tester.pumpAndSettle();
      await tester.enterText(find.byType(TextField).last, 'Family visit');
      await tester.pumpAndSettle();
    },
  ),
  _Shot(
    'approvals',
    reply: (adapter) => adapter.reply(
      'GET /api/v1/leave/approvals',
      200,
      requestsPage(
        (contract('leave-approvals')['items']! as List<Object?>)
            .cast<Map<String, Object?>>()
            .take(2)
            .toList(),
      ),
    ),
    open: (tester) => _go(tester, Routes.approvals),
  ),
  _Shot(
    'ticket',
    reply: (adapter) => replyTicket(
      adapter,
      ticketJson(
        also: {
          'status': 'resolved',
          'isOverdue': false,
          'resolvedAt': '2026-12-10T09:00:00.000Z',
          'canReopen': true,
          'canClose': true,
          'canRate': true,
        },
      ),
    ),
    open: (tester) => _go(tester, Routes.ticketPath(hd1017)),
  ),
  _Shot(
    'helpdesk_queue',
    session: const Session(user: alex, workspaceSlug: 'acme'),
    reply: (adapter) {
      replyHelpdesk(adapter);
      adapter.reply(
        'GET /api/v1/admin/helpdesk/tickets',
        200,
        contract('admin-helpdesk-queue'),
      );
    },
    open: (tester) async {
      await _go(tester, Routes.helpdesk);
      await tester.tap(find.text('Queue'));
      await tester.pumpAndSettle();
    },
  ),
];

void main() {
  for (final shot in _shots) {
    for (final theme in [AppThemeChoice.light, AppThemeChoice.dark]) {
      testWidgets('${shot.name} (${theme.name})', (tester) async {
        tester.view
          ..physicalSize = const Size(390, 844)
          ..devicePixelRatio = 1;
        addTearDown(tester.view.reset);
        final adapter = FakeAdapter();
        replySignedInBasics(adapter);
        shot.reply(adapter);
        await pumpStaffHub(
          tester,
          auth: AuthSignedIn(shot.session),
          adapter: adapter,
          theme: MemoryThemePrefs(theme),
          overrides: [
            clockProvider.overrideWithValue(
              FixedClock(shot.now ?? DateTime(2026, 12, 16, 9)),
            ),
            ...shot.overrides,
          ],
        );
        await shot.open(tester);
        await expectLater(
          find.byType(StaffHubApp),
          matchesGoldenFile('${shot.name}_${theme.name}.png'),
        );
      });
    }
  }
}
