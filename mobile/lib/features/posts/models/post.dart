import 'package:flutter/foundation.dart';
import 'package:staffhub_mobile/core/json.dart';

enum PostKind {
  news,
  announcement;

  static PostKind parse(Object? value) =>
      value == 'announcement' ? announcement : news;
}

@immutable
class DepartmentRef {
  const new({required this.id, required this.name});

  factory fromJson(Json json) =>
      DepartmentRef(id: json['id']! as String, name: json['name']! as String);

  final String id;
  final String name;

  @override
  bool operator ==(Object other) =>
      other is DepartmentRef && other.id == id && other.name == name;

  @override
  int get hashCode => Object.hash(id, name);
}

@immutable
class PostAuthor {
  const new({
    required this.id,
    required this.fullName,
    this.jobTitle,
    this.avatarUrl,
  });

  factory fromJson(Json json) => PostAuthor(
    id: json['id']! as String,
    fullName: json['fullName']! as String,
    jobTitle: json['jobTitle'] as String?,
    avatarUrl: json['avatarUrl'] as String?,
  );

  final String id;
  final String fullName;
  final String? jobTitle;
  final String? avatarUrl;

  @override
  bool operator ==(Object other) =>
      other is PostAuthor &&
      other.id == id &&
      other.fullName == fullName &&
      other.jobTitle == jobTitle &&
      other.avatarUrl == avatarUrl;

  @override
  int get hashCode => Object.hash(id, fullName, jobTitle, avatarUrl);
}

/// A post as lists show it.
@immutable
class PostSummary {
  const new({
    required this.id,
    required this.kind,
    required this.title,
    required this.summary,
    required this.isPinned,
    required this.requiresAck,
    required this.publishedAt,
    required this.author,
    this.coverUrl,
    this.department,
    this.acknowledgedAt,
  });

  factory fromJson(Json json) => PostSummary(
    id: json['id']! as String,
    kind: PostKind.parse(json['kind']),
    title: json['title']! as String,
    summary: json['summary'] as String? ?? '',
    coverUrl: json['coverUrl'] as String?,
    department: switch (json['department']) {
      final Json department => DepartmentRef.fromJson(department),
      _ => null,
    },
    isPinned: json['isPinned']! as bool,
    requiresAck: json['requiresAck']! as bool,
    publishedAt: DateTime.parse(json['publishedAt']! as String),
    author: PostAuthor.fromJson(jsonMap(json, 'author')),
    acknowledgedAt: jsonTime(json, 'acknowledgedAt'),
  );

  final String id;
  final PostKind kind;
  final String title;
  final String summary;
  final String? coverUrl;
  final DepartmentRef? department;
  final bool isPinned;
  final bool requiresAck;
  final DateTime publishedAt;
  final PostAuthor author;
  final DateTime? acknowledgedAt;

  /// Whether this person still has to acknowledge it.
  bool get awaitsAcknowledgement => requiresAck && acknowledgedAt == null;

  PostSummary acknowledged(DateTime at) => PostSummary(
    id: id,
    kind: kind,
    title: title,
    summary: summary,
    coverUrl: coverUrl,
    department: department,
    isPinned: isPinned,
    requiresAck: requiresAck,
    publishedAt: publishedAt,
    author: author,
    acknowledgedAt: at,
  );

  @override
  bool operator ==(Object other) =>
      other is PostSummary &&
      other.id == id &&
      other.kind == kind &&
      other.title == title &&
      other.summary == summary &&
      other.coverUrl == coverUrl &&
      other.department == department &&
      other.isPinned == isPinned &&
      other.requiresAck == requiresAck &&
      other.publishedAt == publishedAt &&
      other.author == author &&
      other.acknowledgedAt == acknowledgedAt;

  @override
  int get hashCode => Object.hash(
    id,
    kind,
    title,
    summary,
    coverUrl,
    department,
    isPinned,
    requiresAck,
    publishedAt,
    author,
    acknowledgedAt,
  );
}

/// A whole post: its summary and its Markdown body.
@immutable
class PostDetail {
  const new({required this.summary, required this.bodyMd});

  factory fromJson(Json json) => PostDetail(
    summary: PostSummary.fromJson(json),
    bodyMd: json['bodyMd']! as String,
  );

  final PostSummary summary;
  final String bodyMd;

  PostDetail acknowledged(DateTime at) =>
      PostDetail(summary: summary.acknowledged(at), bodyMd: bodyMd);

  @override
  bool operator ==(Object other) =>
      other is PostDetail && other.summary == summary && other.bodyMd == bodyMd;

  @override
  int get hashCode => Object.hash(summary, bodyMd);
}
