import 'contracts.dart';
import 'fake_adapter.dart';

/// HD-1017 from `helpdesk-ticket.json`, with [also] laid over it.
Map<String, Object?> ticketJson({Map<String, Object?> also = const {}}) => {
  ...contract('helpdesk-ticket'),
  ...also,
};

/// The id of HD-1017.
String get hd1017 => contract('helpdesk-ticket')['id']! as String;

/// An attachment as the API lists it.
Map<String, Object?> attachmentJson({
  String id = 'a1',
  String fileName = 'screenshot.png',
  int sizeBytes = 2516582,
  String downloadUrl = 'http://localhost:4000/files/a1?sig=old',
}) => {
  'id': id,
  'fileName': fileName,
  'mime': 'image/png',
  'sizeBytes': sizeBytes,
  'uploadedBy': null,
  'createdAt': '2026-12-09T10:00:00.000Z',
  'downloadUrl': downloadUrl,
};

/// A page of tickets.
Map<String, Object?> ticketsPage(List<Map<String, Object?>> items) => {
  'items': items,
  'page': 1,
  'pageSize': 20,
  'total': items.length,
};

/// Answers a ticket screen's four loads from the fixtures.
void replyTicket(
  FakeAdapter adapter,
  Map<String, Object?> ticket, {
  List<Map<String, Object?>> attachments = const [],
}) {
  final base = '/api/v1/helpdesk/tickets/${ticket['id']}';
  adapter
    ..reply('GET $base', 200, ticket)
    ..reply('GET $base/comments', 200, contract('helpdesk-comments'))
    ..reply('GET $base/events', 200, contract('helpdesk-events'))
    ..reply('GET $base/attachments', 200, {'items': attachments});
}

/// Answers the Helpdesk tab's list from the fixtures.
void replyHelpdesk(FakeAdapter adapter) => adapter.reply(
  'GET /api/v1/helpdesk/tickets',
  200,
  contract('helpdesk-tickets'),
);
