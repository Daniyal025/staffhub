import 'package:flutter/foundation.dart';
import 'package:staffhub_mobile/core/json.dart';
import 'package:staffhub_mobile/core/models/user_summary.dart';

T _parse<T extends Enum>(
  List<T> values,
  String Function(T) wire,
  Object? value,
) => values.firstWhere(
  (item) => wire(item) == value,
  orElse: () => throw FormatException('Unknown $T', value),
);

UserSummary? _person(Json json, String key) => switch (json[key]) {
  final Json person => UserSummary.fromJson(person),
  _ => null,
};

/// Where a ticket stands.
enum TicketStatus {
  open('open'),
  inProgress('in_progress'),
  resolved('resolved'),
  closed('closed');

  new(this.wire);

  /// How the API spells it.
  final String wire;

  /// Reads the API's status; anything else is a contract break.
  static TicketStatus parse(Object? value) =>
      _parse(values, (status) => status.wire, value);

  /// The statuses an admin can move this one to, as the API allows them.
  Set<TicketStatus> get movesTo => switch (this) {
    open => const {inProgress, resolved},
    inProgress => const {open, resolved},
    resolved => const {open, closed},
    closed => const {},
  };
}

/// How urgent a ticket is.
enum TicketPriority {
  low,
  medium,
  high,
  urgent;

  /// Reads the API's priority; anything else is a contract break.
  static TicketPriority parse(Object? value) =>
      _parse(values, (priority) => priority.name, value);
}

/// What happened to a ticket, as its timeline records it.
enum TicketEventType {
  created('created'),
  statusChanged('status_changed'),
  priorityChanged('priority_changed'),
  categoryChanged('category_changed'),
  assigned('assigned'),
  attachmentAdded('attachment_added'),
  rated('rated');

  new(this.wire);

  final String wire;

  static TicketEventType parse(Object? value) =>
      _parse(values, (type) => type.wire, value);
}

/// A helpdesk category, such as IT or HR.
@immutable
class TicketCategory {
  const new({required this.id, required this.name});

  factory fromJson(Json json) =>
      TicketCategory(id: json['id']! as String, name: json['name']! as String);

  final String id;
  final String name;

  @override
  bool operator ==(Object other) =>
      other is TicketCategory && other.id == id && other.name == name;

  @override
  int get hashCode => Object.hash(id, name);
}

/// A helpdesk ticket.
@immutable
class Ticket {
  const new({
    required this.id,
    required this.reference,
    required this.subject,
    required this.category,
    required this.priority,
    required this.status,
    required this.requester,
    required this.dueAt,
    required this.isOverdue,
    required this.createdAt,
    required this.updatedAt,
    this.assignee,
    this.resolvedAt,
    this.satisfaction,
    this.canComment = false,
    this.canReopen = false,
    this.canClose = false,
    this.canRate = false,
    this.canManage = false,
    this.description,
  });

  factory fromJson(Json json) => Ticket(
    id: json['id']! as String,
    reference: json['reference']! as String,
    subject: json['subject']! as String,
    category: TicketCategory.fromJson(jsonMap(json, 'category')),
    priority: TicketPriority.parse(json['priority']),
    status: TicketStatus.parse(json['status']),
    requester: UserSummary.fromJson(jsonMap(json, 'requester')),
    assignee: _person(json, 'assignee'),
    dueAt: DateTime.parse(json['dueAt']! as String),
    isOverdue: json['isOverdue'] as bool? ?? false,
    resolvedAt: jsonTime(json, 'resolvedAt'),
    satisfaction: json['satisfaction'] as int?,
    createdAt: DateTime.parse(json['createdAt']! as String),
    updatedAt: DateTime.parse(json['updatedAt']! as String),
    canComment: json['canComment'] as bool? ?? false,
    canReopen: json['canReopen'] as bool? ?? false,
    canClose: json['canClose'] as bool? ?? false,
    canRate: json['canRate'] as bool? ?? false,
    canManage: json['canManage'] as bool? ?? false,
    description: json['description'] as String?,
  );

  final String id;

  /// The reference people quote, such as HD-1042.
  final String reference;
  final String subject;
  final TicketCategory category;
  final TicketPriority priority;
  final TicketStatus status;
  final UserSummary requester;
  final UserSummary? assignee;
  final DateTime dueAt;
  final bool isOverdue;
  final DateTime? resolvedAt;

  /// The requester's rating, 1 to 5, once given.
  final int? satisfaction;
  final DateTime createdAt;
  final DateTime updatedAt;
  final bool canComment;
  final bool canReopen;
  final bool canClose;
  final bool canRate;
  final bool canManage;

  /// What the requester wrote; null in lists.
  final String? description;
}

/// A comment, or an internal note, on a ticket.
@immutable
class TicketComment {
  const new({
    required this.id,
    required this.body,
    required this.isInternal,
    required this.createdAt,
    this.author,
  });

  factory fromJson(Json json) => TicketComment(
    id: json['id']! as String,
    author: _person(json, 'author'),
    body: json['body']! as String,
    isInternal: json['isInternal'] as bool? ?? false,
    createdAt: DateTime.parse(json['createdAt']! as String),
  );

  final String id;
  final UserSummary? author;
  final String body;

  /// Seen only by admins.
  final bool isInternal;
  final DateTime createdAt;
}

/// One entry in a ticket's timeline.
@immutable
class TicketEvent {
  const new({
    required this.id,
    required this.type,
    required this.createdAt,
    this.actor,
    this.from,
    this.to,
  });

  factory fromJson(Json json) => TicketEvent(
    id: json['id']! as String,
    type: TicketEventType.parse(json['type']),
    actor: _person(json, 'actor'),
    from: json['from'] as String?,
    to: json['to'] as String?,
    createdAt: DateTime.parse(json['createdAt']! as String),
  );

  final String id;
  final TicketEventType type;
  final UserSummary? actor;

  /// The value before: a status, a priority, a category or a person's name.
  final String? from;

  /// The value after.
  final String? to;
  final DateTime createdAt;
}

/// A file attached to a ticket.
@immutable
class TicketAttachment {
  const new({
    required this.id,
    required this.fileName,
    required this.mime,
    required this.sizeBytes,
    required this.createdAt,
    required this.downloadUrl,
    this.uploadedBy,
  });

  factory fromJson(Json json) => TicketAttachment(
    id: json['id']! as String,
    fileName: json['fileName']! as String,
    mime: json['mime']! as String,
    sizeBytes: json['sizeBytes']! as int,
    uploadedBy: _person(json, 'uploadedBy'),
    createdAt: DateTime.parse(json['createdAt']! as String),
    downloadUrl: Uri.parse(json['downloadUrl']! as String),
  );

  final String id;
  final String fileName;
  final String mime;
  final int sizeBytes;
  final UserSummary? uploadedBy;
  final DateTime createdAt;

  /// A signed link; it lasts a few minutes, so fetch it again before use.
  final Uri downloadUrl;
}
