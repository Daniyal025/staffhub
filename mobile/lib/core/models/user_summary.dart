import 'package:flutter/foundation.dart';
import 'package:staffhub_mobile/core/json.dart';

/// Someone named on a record: an author, a requester, an assignee.
@immutable
class UserSummary {
  const new({
    required this.id,
    required this.fullName,
    this.jobTitle,
    this.avatarUrl,
  });

  /// Reads the API's `UserSummary`; an empty job title or avatar is none.
  factory fromJson(Json json) => UserSummary(
    id: json['id']! as String,
    fullName: json['fullName']! as String,
    jobTitle: nonEmpty(json['jobTitle'] as String?),
    avatarUrl: nonEmpty(json['avatarUrl'] as String?),
  );

  final String id;
  final String fullName;
  final String? jobTitle;
  final String? avatarUrl;

  @override
  bool operator ==(Object other) =>
      other is UserSummary &&
      other.id == id &&
      other.fullName == fullName &&
      other.jobTitle == jobTitle &&
      other.avatarUrl == avatarUrl;

  @override
  int get hashCode => Object.hash(id, fullName, jobTitle, avatarUrl);
}
