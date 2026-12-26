import 'package:dio/dio.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:staffhub_mobile/core/api/api_providers.dart';
import 'package:staffhub_mobile/core/api/failure_from_error.dart';
import 'package:staffhub_mobile/core/api/paged.dart';
import 'package:staffhub_mobile/core/json.dart';
import 'package:staffhub_mobile/core/models/user_summary.dart';
import 'package:staffhub_mobile/core/platform/file_picker_service.dart';
import 'package:staffhub_mobile/core/result/failure.dart';
import 'package:staffhub_mobile/core/result/result.dart';
import 'package:staffhub_mobile/features/helpdesk/models/ticket.dart';

/// How many tickets one page holds.
const ticketsPageSize = 20;

final class _Unchanged {
  const new();
}

/// Passed for a field [HelpdeskRepository.update] should leave alone.
const Object unchanged = _Unchanged();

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

  /// One page of every ticket in the organisation (admins), narrowed by the
  /// filters given; a filter left null is not sent.
  Future<Result<Paged<Ticket>, Failure>> queue({
    TicketStatus? status,
    TicketPriority? priority,
    bool? unassigned,
    bool? overdue,
    String? q,
    int page = 1,
  }) => guard(() async {
    final response = await _dio.get<Json>(
      '/api/v1/admin/helpdesk/tickets',
      queryParameters: {
        'page': page,
        'pageSize': ticketsPageSize,
        'status': ?status?.wire,
        'priority': ?priority?.name,
        'unassigned': ?unassigned?.toString(),
        'overdue': ?overdue?.toString(),
        'q': ?q,
      },
    );
    return Paged.fromJson(response.data!, Ticket.fromJson);
  });

  /// Changes a ticket's status, priority or assignee (admins). Only the
  /// fields given are sent; [assigneeId] null unassigns it.
  Future<Result<Ticket, Failure>> update(
    String id, {
    TicketStatus? status,
    TicketPriority? priority,
    Object? assigneeId = unchanged,
  }) => guard(() async {
    final response = await _dio.patch<Json>(
      '/api/v1/admin/helpdesk/tickets/${Uri.encodeComponent(id)}',
      data: {
        'status': ?status?.wire,
        'priority': ?priority?.name,
        if (assigneeId != unchanged) 'assigneeId': assigneeId as String?,
      },
    );
    return Ticket.fromJson(response.data!);
  });

  /// Who a ticket can be assigned to: active admins, and the owner (the API
  /// cannot filter by owner, so the owner comes from the active people), by
  /// name. This mirrors the web's assignee picker.
  Future<Result<List<UserSummary>, Failure>> assignees() => guard(() async {
    Future<List<Json>> people(Map<String, Object> query) async {
      final response = await _dio.get<Json>(
        '/api/v1/admin/users',
        queryParameters: query,
      );
      return (response.data!['items']! as List<Object?>).cast<Json>();
    }

    final (admins, active) = await (
      people({'role': 'admin', 'status': 'active', 'pageSize': 100}),
      people({'status': 'active', 'pageSize': 100}),
    ).wait;
    final byId = <String, UserSummary>{
      for (final person in [...admins, ...active])
        if (person['role'] == 'admin' || person['role'] == 'owner')
          person['id']! as String: UserSummary.fromJson(person),
    };
    return byId.values.toList()
      ..sort((a, b) => a.fullName.compareTo(b.fullName));
  });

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
