import 'package:flutter/foundation.dart';

/// The signed-in person's workspace.
@immutable
class Organization {
  const new({
    required this.id,
    required this.slug,
    required this.name,
    required this.isSandbox,
    this.logoUrl,
    this.expiresAt,
  });

  factory fromJson(Map<String, Object?> json) => Organization(
    id: json['id']! as String,
    slug: json['slug']! as String,
    name: json['name']! as String,
    isSandbox: json['isSandbox']! as bool,
    logoUrl: json['logoUrl'] as String?,
    expiresAt: switch (json['expiresAt']) {
      final String at => DateTime.parse(at),
      _ => null,
    },
  );

  final String id;
  final String slug;
  final String name;
  final bool isSandbox;
  final String? logoUrl;

  /// When a demo workspace closes; null for real workspaces.
  final DateTime? expiresAt;

  @override
  bool operator ==(Object other) =>
      other is Organization &&
      other.id == id &&
      other.slug == slug &&
      other.name == name &&
      other.isSandbox == isSandbox &&
      other.logoUrl == logoUrl &&
      other.expiresAt == expiresAt;

  @override
  int get hashCode =>
      Object.hash(id, slug, name, isSandbox, logoUrl, expiresAt);
}
