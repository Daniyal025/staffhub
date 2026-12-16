import 'package:flutter_test/flutter_test.dart';
import 'package:staffhub_mobile/core/result/failure.dart';
import 'package:staffhub_mobile/core/result/result.dart';
import 'package:staffhub_mobile/features/home/data/dashboard_repository.dart';
import 'package:staffhub_mobile/features/home/models/dashboard.dart';

import '../../support/contracts.dart';
import '../../support/fake_adapter.dart';

void main() {
  test('decodes the dashboard contract fixture', () async {
    final adapter = FakeAdapter()
      ..reply('GET /api/v1/dashboard', 200, contract('dashboard'));
    final result = await DashboardRepository(fakeDio(adapter)).fetch();
    final dashboard = (result as Ok<Dashboard, Failure>).value;
    expect(dashboard.leaveBalances.first.leaveType.name, 'Annual');
    expect(dashboard.leaveBalances.first.available, 17);
    expect(dashboard.leaveBalances.first.entitled, 20);
    expect(dashboard.tickets.inProgress, 1);
    expect(dashboard.tickets.overdue, 1);
    expect(dashboard.pinnedPosts.single.title, 'Welcome to the staff intranet');
    expect(dashboard.upcomingHolidays.first.date, DateTime(2026, 12, 25));
    expect(dashboard.pendingApprovals, 0);
    expect(dashboard.unreadNotifications, 1);
  });
}
