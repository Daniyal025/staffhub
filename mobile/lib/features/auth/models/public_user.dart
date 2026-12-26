import 'package:flutter/foundation.dart';
import 'package:staffhub_mobile/core/json.dart';

enum UserRole {
  employee,
  admin,
  owner;

  /// Unknown roles read as employee, the least privileged.
  static UserRole parse(Object? value) => switch (value) {
    'owner' => owner,
    'admin' => admin,
    _ => employee,
  };

  bool get isAdmin => this != employee;
}

/// The signed-in person, as the API describes them.
@immutable
class PublicUser {
  const new({
    required this.id,
    required this.email,
    required this.fullName,
    required this.role,
    this.departmentId,
    this.jobTitle,
    this.avatarUrl,
  });

  factory fromJson(Map<String, Object?> json) => PublicUser(
    id: json['id']! as String,
    email: json['email']! as String,
    fullName: json['fullName']! as String,
    role: UserRole.parse(json['role']),
    departmentId: json['departmentId'] as String?,
    jobTitle: nonEmpty(json['jobTitle'] as String?),
    avatarUrl: json['avatarUrl'] as String?,
  );

  final String id;
  final String email;
  final String fullName;
  final UserRole role;
  final String? departmentId;
  final String? jobTitle;
  final String? avatarUrl;

  String get firstName => fullName.split(' ').first;

  @override
  bool operator ==(Object other) =>
      other is PublicUser &&
      other.id == id &&
      other.email == email &&
      other.fullName == fullName &&
      other.role == role &&
      other.departmentId == departmentId &&
      other.jobTitle == jobTitle &&
      other.avatarUrl == avatarUrl;

  @override
  int get hashCode =>
      Object.hash(id, email, fullName, role, departmentId, jobTitle, avatarUrl);
}
