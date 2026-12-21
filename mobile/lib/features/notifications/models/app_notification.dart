import 'package:flutter/foundation.dart';
import 'package:staffhub_mobile/core/json.dart';

/// Something that happened that this person should know about.
@immutable
class AppNotification {
  const new({
    required this.id,
    required this.type,
    required this.title,
    required this.createdAt,
    this.body,
    this.link,
    this.readAt,
  });

  factory fromJson(Json json) => AppNotification(
    id: json['id']! as String,
    type: json['type']! as String,
    title: json['title']! as String,
    body: nonEmpty(json['body'] as String?),
    link: json['link'] as String?,
    readAt: jsonTime(json, 'readAt'),
    createdAt: DateTime.parse(json['createdAt']! as String),
  );

  final String id;
  final String type;
  final String title;
  final String? body;

  /// A portal path such as `/posts/<id>`.
  final String? link;
  final DateTime? readAt;
  final DateTime createdAt;

  bool get isUnread => readAt == null;

  AppNotification withReadAt(DateTime? at) => AppNotification(
    id: id,
    type: type,
    title: title,
    body: body,
    link: link,
    readAt: at,
    createdAt: createdAt,
  );

  @override
  bool operator ==(Object other) =>
      other is AppNotification &&
      other.id == id &&
      other.type == type &&
      other.title == title &&
      other.body == body &&
      other.link == link &&
      other.readAt == readAt &&
      other.createdAt == createdAt;

  @override
  int get hashCode =>
      Object.hash(id, type, title, body, link, readAt, createdAt);
}
