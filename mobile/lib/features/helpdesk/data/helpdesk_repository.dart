import 'package:dio/dio.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:staffhub_mobile/core/api/api_providers.dart';
import 'package:staffhub_mobile/core/api/failure_from_error.dart';
import 'package:staffhub_mobile/core/api/paged.dart';
import 'package:staffhub_mobile/core/json.dart';
import 'package:staffhub_mobile/core/platform/file_picker_service.dart';
import 'package:staffhub_mobile/core/result/failure.dart';
import 'package:staffhub_mobile/core/result/result.dart';
import 'package:staffhub_mobile/features/helpdesk/models/ticket.dart';

/// How many tickets one page holds.
const ticketsPageSize = 20;

/// Reads and acts on this person's helpdesk tickets.
class HelpdeskRepository {
  const new(this._dio);

  final Dio _dio;

  static String _ticket(String id) =>
      '/api/v1/helpdesk/tickets/${Uri.encodeComponent(id)}';

  Future<List<T>> _items<T>(String path, T Function(Json) decode) async {
    final response = await _dio.get<Json>(path);
    return jsonList(response.data!, 'items', decode);
  }

  Future<Ticket> _post(String path, [Object? data]) async {
    final response = await _dio.post<Json>(path, data: data);
    return Ticket.fromJson(response.data!);
  }

  /// The categories a ticket can be raised in.
  Future<Result<List<TicketCategory>, Failure>> categories() => guard(
    () => _items('/api/v1/helpdesk/categories', TicketCategory.fromJson),
  );

  /// One page of this person's own tickets with [status] (all when null).
  Future<Result<Paged<Ticket>, Failure>> myTickets({
    TicketStatus? status,
    int page = 1,
  }) => guard(() async {
    final response = await _dio.get<Json>(
      '/api/v1/helpdesk/tickets',
      queryParameters: {
        'page': page,
        'pageSize': ticketsPageSize,
        'status': ?status?.wire,
      },
    );
    return Paged.fromJson(response.data!, Ticket.fromJson);
  });

  /// Raises a ticket.
  Future<Result<Ticket, Failure>> create({
    required String categoryId,
    required String subject,
    required String description,
    TicketPriority priority = TicketPriority.medium,
  }) => guard(
    () => _post('/api/v1/helpdesk/tickets', {
      'categoryId': categoryId,
      'priority': priority.name,
      'subject': subject,
      'description': description,
    }),
  );

  /// Uploads [file] to ticket [ticketId].
  Future<Result<TicketAttachment, Failure>> addAttachment(
    String ticketId,
    PickedFile file,
  ) => guard(() async {
    final path = file.path;
    final part = path != null
        ? await MultipartFile.fromFile(path, filename: file.name)
        : MultipartFile.fromBytes(file.bytes!, filename: file.name);
    final response = await _dio.post<Json>(
      '${_ticket(ticketId)}/attachments',
      data: FormData.fromMap({'file': part}),
    );
    return TicketAttachment.fromJson(response.data!);
  });

  /// One ticket, with its description.
  Future<Result<Ticket, Failure>> ticket(String id) => guard(() async {
    final response = await _dio.get<Json>(_ticket(id));
    return Ticket.fromJson(response.data!);
  });

  Future<Result<List<TicketComment>, Failure>> comments(String id) =>
      guard(() => _items('${_ticket(id)}/comments', TicketComment.fromJson));

  Future<Result<List<TicketEvent>, Failure>> events(String id) =>
      guard(() => _items('${_ticket(id)}/events', TicketEvent.fromJson));

  /// The ticket's files, each with a fresh download link.
  Future<Result<List<TicketAttachment>, Failure>> attachments(String id) =>
      guard(
        () => _items('${_ticket(id)}/attachments', TicketAttachment.fromJson),
      );

  /// Adds a comment; [internal] makes it a note only admins see.
  Future<Result<TicketComment, Failure>> addComment(
    String id,
    String body, {
    bool internal = false,
  }) => guard(() async {
    final response = await _dio.post<Json>(
      '${_ticket(id)}/comments',
      data: {'body': body.trim(), if (internal) 'isInternal': true},
    );
    return TicketComment.fromJson(response.data!);
  });

  Future<Result<Ticket, Failure>> reopen(String id) =>
      guard(() => _post('${_ticket(id)}/reopen'));

  Future<Result<Ticket, Failure>> close(String id) =>
      guard(() => _post('${_ticket(id)}/close'));

  /// Rates a resolved ticket, 1 (poor) to 5 (excellent).
  Future<Result<Ticket, Failure>> rate(String id, int rating) =>
      guard(() => _post('${_ticket(id)}/rating', {'rating': rating}));
}

final Provider<HelpdeskRepository> helpdeskRepositoryProvider =
    Provider<HelpdeskRepository>(
      (ref) => HelpdeskRepository(ref.watch(apiDioProvider)),
    );
