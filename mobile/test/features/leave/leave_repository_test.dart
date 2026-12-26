import 'package:flutter_test/flutter_test.dart';
import 'package:staffhub_mobile/core/api/paged.dart';
import 'package:staffhub_mobile/core/result/failure.dart';
import 'package:staffhub_mobile/core/result/result.dart';
import 'package:staffhub_mobile/features/leave/data/leave_repository.dart';
import 'package:staffhub_mobile/features/leave/models/leave.dart';

import '../../support/contracts.dart';
import '../../support/fake_adapter.dart';

void main() {
  test('decodes the balances, requests and request fixtures', () {
    final balances = [
      for (final item in contract('leave-balances')['items']! as List<Object?>)
        LeaveBalance.fromJson(item! as Map<String, Object?>),
    ];
    final annual = balances.firstWhere((b) => b.leaveType.name == 'Annual');
    expect(annual.available, 17);
    expect(annual.tracksBalance, isTrue);
    final unpaid = balances.firstWhere((b) => b.leaveType.name == 'Unpaid');
    expect(unpaid.available, isNull);
    expect(unpaid.tracksBalance, isFalse);

    final page = Paged.fromJson(
      contract('leave-requests'),
      LeaveRequest.fromJson,
    );
    expect(page.items, hasLength(2));
    expect(page.items.first.status, LeaveStatus.pending);
    expect(page.items.first.startDate, DateTime(2027, 1, 7));

    final request = LeaveRequest.fromJson(contract('leave-request'));
    expect(request.user.fullName, 'Sam Rivera');
    expect(request.status, LeaveStatus.approved);
    expect(request.workingDays, 3);
    expect(request.decidedBy?.fullName, 'Rania Gunawardena');
    expect(request.decisionNote, isNull);
    expect(request.canCancel, isFalse);
  });

  test('an unknown status is refused', () {
    expect(() => LeaveStatus.parse('lost'), throwsFormatException);
  });

  test('myRequests sends the status and page', () async {
    final adapter = FakeAdapter()
      ..reply('GET /api/v1/leave/requests', 200, contract('leave-requests'));
    final result = await LeaveRepository(fakeDio(adapter))
        .myRequests(status: LeaveStatus.pending, page: 2);
    expect(result, isA<Ok<Paged<LeaveRequest>, Failure>>());
    expect(adapter.requests.single.uri.queryParameters, {
      'page': '2',
      'pageSize': '20',
      'status': 'pending',
    });
  });

  test('balances reads the items', () async {
    final adapter = FakeAdapter()
      ..reply('GET /api/v1/leave/balances', 200, contract('leave-balances'));
    final result = await LeaveRepository(fakeDio(adapter)).balances();
    expect(switch (result) {
      Ok(:final value) => value.length,
      Err() => -1,
    }, 5);
  });

  test('cancel posts to the request', () async {
    final adapter = FakeAdapter()
      ..reply(
        'POST /api/v1/leave/requests/r1/cancel',
        200,
        contract('leave-request'),
      );
    final result = await LeaveRepository(fakeDio(adapter)).cancel('r1');
    expect(result, isA<Ok<LeaveRequest, Failure>>());
    expect(adapter.count('POST /api/v1/leave/requests/r1/cancel'), 1);
  });

  test('types reads the leave types', () async {
    final adapter = FakeAdapter()
      ..reply('GET /api/v1/leave/types', 200, contract('leave-types'));
    final result = await LeaveRepository(fakeDio(adapter)).types();
    expect(switch (result) {
      Ok(:final value) => value.first.name,
      Err() => null,
    }, 'Annual');
  });

  test('workingDays sends calendar dates and half day', () async {
    final adapter = FakeAdapter()
      ..reply('GET /api/v1/leave/working-days', 200, {'workingDays': 3});
    final result = await LeaveRepository(fakeDio(adapter))
        .workingDays(start: DateTime(2027, 3, 3), end: DateTime(2027, 3, 5));
    expect(result, isA<Ok<num, Failure>>());
    expect(adapter.requests.single.uri.queryParameters, {
      'startDate': '2027-03-03',
      'endDate': '2027-03-05',
      'halfDay': 'false',
    });
  });

  test('submit posts calendar dates and leaves out a blank reason', () async {
    final adapter = FakeAdapter()
      ..reply('POST /api/v1/leave/requests', 201, contract('leave-request'));
    final repository = LeaveRepository(fakeDio(adapter));
    await repository.submit(
      leaveTypeId: 't1',
      start: DateTime(2027, 3, 3, 23, 30),
      end: DateTime(2027, 3, 5),
      reason: '   ',
    );
    expect(adapter.requests.single.data, {
      'leaveTypeId': 't1',
      'startDate': '2027-03-03',
      'endDate': '2027-03-05',
      'halfDay': false,
    });
    await repository.submit(
      leaveTypeId: 't1',
      start: DateTime(2027, 3, 3),
      end: DateTime(2027, 3, 3),
      halfDay: true,
      reason: ' Wedding ',
    );
    expect(adapter.requests.last.data, {
      'leaveTypeId': 't1',
      'startDate': '2027-03-03',
      'endDate': '2027-03-03',
      'halfDay': true,
      'reason': 'Wedding',
    });
  });

  test('approvals decodes as a page of requests', () async {
    final adapter = FakeAdapter()
      ..reply('GET /api/v1/leave/approvals', 200, contract('leave-approvals'));
    final result = await LeaveRepository(fakeDio(adapter)).approvals();
    expect(
      switch (result) {
        Ok(:final value) => (value.total, value.items.first.canDecide),
        Err() => null,
      },
      (7, true),
    );
  });

  test('approve sends the note only when there is one', () async {
    final adapter = FakeAdapter()
      ..reply(
        'POST /api/v1/leave/requests/r1/approve',
        200,
        contract('leave-request'),
      );
    final repository = LeaveRepository(fakeDio(adapter));
    await repository.approve('r1', note: 'Enjoy');
    expect(adapter.requests.single.data, {'note': 'Enjoy'});
    await repository.approve('r1');
    expect(adapter.requests.last.data, anyOf(isNull, isEmpty));
  });

  test('reject sends the reason', () async {
    final adapter = FakeAdapter()
      ..reply(
        'POST /api/v1/leave/requests/r1/reject',
        200,
        contract('leave-request'),
      );
    await LeaveRepository(fakeDio(adapter)).reject('r1', note: 'Clash');
    expect(adapter.requests.single.data, {'note': 'Clash'});
  });
}
