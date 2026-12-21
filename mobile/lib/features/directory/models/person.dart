import 'package:flutter/foundation.dart';
import 'package:staffhub_mobile/core/json.dart';

/// A person in the staff directory.
@immutable
class DirectoryPerson {
  const new({
    required this.id,
    required this.fullName,
    required this.email,
    this.jobTitle,
    this.avatarUrl,
    this.departmentId,
    this.departmentName,
    this.phone,
    this.extension,
    this.location,
  });

  factory fromJson(Json json) => DirectoryPerson(
    id: json['id']! as String,
    fullName: json['fullName']! as String,
    email: json['email']! as String,
    jobTitle: nonEmpty(json['jobTitle'] as String?),
    avatarUrl: nonEmpty(json['avatarUrl'] as String?),
    departmentId: json['departmentId'] as String?,
    departmentName: nonEmpty(json['departmentName'] as String?),
    phone: nonEmpty(json['phone'] as String?),
    extension: nonEmpty(json['extension'] as String?),
    location: nonEmpty(json['location'] as String?),
  );

  final String id;
  final String fullName;
  final String email;
  final String? jobTitle;
  final String? avatarUrl;
  final String? departmentId;
  final String? departmentName;
  final String? phone;
  final String? extension;
  final String? location;

  /// Job title and department, as one line.
  String get role => [?jobTitle, ?departmentName].join(', ');
}

/// Someone a profile links to: a manager or a direct report.
@immutable
class PersonRef {
  const new({
    required this.id,
    required this.fullName,
    this.jobTitle,
    this.avatarUrl,
  });

  factory fromJson(Json json) => PersonRef(
    id: json['id']! as String,
    fullName: json['fullName']! as String,
    jobTitle: nonEmpty(json['jobTitle'] as String?),
    avatarUrl: nonEmpty(json['avatarUrl'] as String?),
  );

  final String id;
  final String fullName;
  final String? jobTitle;
  final String? avatarUrl;
}

/// A whole directory profile.
@immutable
class PersonProfile {
  const new({
    required this.person,
    required this.directReports,
    this.hiredOn,
    this.manager,
  });

  factory fromJson(Json json) => PersonProfile(
    person: DirectoryPerson.fromJson(json),
    hiredOn: json['hiredOn'] as String?,
    manager: switch (json['manager']) {
      final Json manager => PersonRef.fromJson(manager),
      _ => null,
    },
    directReports: jsonList(json, 'directReports', PersonRef.fromJson),
  );

  final DirectoryPerson person;

  /// A calendar date, `YYYY-MM-DD`.
  final String? hiredOn;
  final PersonRef? manager;
  final List<PersonRef> directReports;
}
