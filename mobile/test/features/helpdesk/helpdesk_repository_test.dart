import 'package:dio/dio.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:staffhub_mobile/core/result/failure.dart';
import 'package:staffhub_mobile/core/result/result.dart';
import 'package:staffhub_mobile/features/helpdesk/data/helpdesk_repository.dart';
import 'package:staffhub_mobile/features/helpdesk/models/ticket.dart';

import '../../support/contracts.dart';
import '../../support/fake_adapter.dart';
import '../../support/files.dart';
import '../../support/tickets.dart';

T ok<T>(Result<T, Failure> result) => switch (result) {
  Ok(:final value) => value,
  Err(:final failure) => throw StateError('$failure'),
};

void main() {
  test('decodes the ticket fixtures', () {
    final ticket = Ticket.fromJson(contract('helpdesk-ticket'));
    expect(ticket.reference, 'HD-1017');
    expect(ticket.status, TicketStatus.inProgress);
    expect(ticket.priority, TicketPriority.medium);
    expect(ticket.isOverdue, isTrue);
    expect(ticket.assignee?.fullName, 'Alex Morgan');
    expect(ticket.category.name, 'IT');
    expect(ticket.description, startsWith('My password was reset'));

    final listed = Ticket.fromJson(
      (contract('helpdesk-tickets')['items']! as List<Object?>).first!
          as Map<String, Object?>,
    );
    expect(listed.description, isNull);

    final comment = TicketComment.fromJson(
      (contract('helpdesk-comments')['items']! as List<Object?>).first!
          as Map<String, Object?>,
    );
    expect(comment.author?.fullName, 'Alex Morgan');
    expect(comment.isInternal, isFalse);

    final events = [
      for (final item in contract('helpdesk-events')['items']! as List<Object?>)
        TicketEvent.fromJson(item! as Map<String, Object?>),
    ];
    expect(events.map((e) => e.type), [
      TicketEventType.created,
      TicketEventType.assigned,
      TicketEventType.statusChanged,
    ]);
    expect(events.last.from, 'open');

    final attachment = TicketAttachment.fromJson(attachmentJson());
    expect(attachment.sizeBytes, 2516582);
    expect(attachment.downloadUrl.path, '/files/a1');
  });

  test('categories, tickets, comments, events and attachments load', () async {
    final base = '/api/v1/helpdesk/tickets/$hd1017';
    final adapter = FakeAdapter()
      ..reply(
        'GET /api/v1/helpdesk/categories',
        200,
        contract('helpdesk-categories'),
      )
      ..reply('GET $base/attachments', 200, contract('helpdesk-attachments'));
    replyHelpdesk(adapter);
    replyTicket(adapter, ticketJson());
    final repository = HelpdeskRepository(fakeDio(adapter));
    expect(ok(await repository.categories()), hasLength(5));
    expect(ok(await repository.myTickets()).total, 2);
    expect(ok(await repository.ticket(hd1017)).reference, 'HD-1017');
    expect(ok(await repository.comments(hd1017)), hasLength(1));
    expect(ok(await repository.events(hd1017)), hasLength(3));
    expect(ok(await repository.attachments(hd1017)), isEmpty);
  });

  test('myTickets sends the status as the API spells it', () async {
    final adapter = FakeAdapter();
    replyHelpdesk(adapter);
    await HelpdeskRepository(fakeDio(adapter))
        .myTickets(status: TicketStatus.inProgress);
    expect(
      adapter.requests.single.uri.queryParameters['status'],
      'in_progress',
    );
  });

  test('rate posts the rating', () async {
    final adapter = FakeAdapter()
      ..reply('POST /api/v1/helpdesk/tickets/t1/rating', 200, ticketJson());
    await HelpdeskRepository(fakeDio(adapter)).rate('t1', 4);
    expect(adapter.requests.single.data, {'rating': 4});
  });

  test('addComment posts the body, and internal only when asked', () async {
    final comment =
        (contract('helpdesk-comments')['items']! as List<Object?>).first;
    final adapter = FakeAdapter()
      ..reply('POST /api/v1/helpdesk/tickets/t1/comments', 201, comment);
    final repository = HelpdeskRepository(fakeDio(adapter));
    await repository.addComment('t1', ' Still broken ');
    expect(adapter.requests.last.data, {'body': 'Still broken'});
    await repository.addComment('t1', 'Checked', internal: true);
    expect(adapter.requests.last.data, {'body': 'Checked', 'isInternal': true});
  });

  test('create posts the new ticket, medium unless asked', () async {
    final adapter = FakeAdapter()
      ..reply('POST /api/v1/helpdesk/tickets', 201, ticketJson());
    await HelpdeskRepository(fakeDio(adapter)).create(
      categoryId: 'c1',
      subject: 'Printer jammed',
      description: 'Error E-201',
    );
    expect(adapter.requests.single.data, {
      'categoryId': 'c1',
      'priority': 'medium',
      'subject': 'Printer jammed',
      'description': 'Error E-201',
    });
  });

  test(
    'addAttachment sends the file as the multipart part named file',
    () async {
      final adapter = FakeAdapter()
        ..reply(
          'POST /api/v1/helpdesk/tickets/t1/attachments',
          201,
          attachmentJson(),
        );
      final result = await HelpdeskRepository(fakeDio(adapter))
          .addAttachment('t1', screenshotPng);
      expect(ok(result).fileName, 'screenshot.png');
      final form = adapter.requests.single.data! as FormData;
      expect(form.files.single.key, 'file');
      expect(form.files.single.value.filename, 'screenshot.png');
    },
  );

  test('queue sends only the filters given', () async {
    final adapter = FakeAdapter()
      ..reply(
        'GET /api/v1/admin/helpdesk/tickets',
        200,
        contract('admin-helpdesk-queue'),
      );
    final page = ok(
      await HelpdeskRepository(fakeDio(adapter))
          .queue(unassigned: true, overdue: true, q: 'HD-1042'),
    );
    expect(page.items.first.reference, 'HD-1001');
    expect(
      adapter.requests.single.uri.query,
      'page=1&pageSize=20&unassigned=true&overdue=true&q=HD-1042',
    );
  });

  test('update PATCHes only the fields given', () async {
    final adapter = FakeAdapter()
      ..reply('PATCH /api/v1/admin/helpdesk/tickets/t1', 200, ticketJson());
    final repository = HelpdeskRepository(fakeDio(adapter));
    await repository.update('t1', assigneeId: null);
    expect(adapter.requests.last.data, {'assigneeId': null});
    await repository.update('t1', status: TicketStatus.resolved);
    expect(adapter.requests.last.data, {'status': 'resolved'});
    await repository.update('t1', priority: TicketPriority.urgent);
    expect(adapter.requests.last.data, {'priority': 'urgent'});
  });

  test('assignees are the active admins and the owner, by name', () async {
    final adapter = FakeAdapter()
      ..reply('GET /api/v1/admin/users', 200, contract('admin-users'));
    final people = ok(await HelpdeskRepository(fakeDio(adapter)).assignees());
    expect(people.map((p) => p.fullName), contains('Alex Morgan'));
    expect(people.map((p) => p.fullName), isNot(contains('Aiko Sandoval')));
    expect(adapter.requests.first.uri.queryParameters, {
      'role': 'admin',
      'status': 'active',
      'pageSize': '100',
    });
  });
}
