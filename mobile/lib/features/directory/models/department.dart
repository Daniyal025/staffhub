import 'package:flutter/foundation.dart';
import 'package:staffhub_mobile/core/json.dart';

@immutable
class Department {
  const new({required this.id, required this.slug, required this.name});

  factory fromJson(Json json) => Department(
    id: json['id']! as String,
    slug: json['slug']! as String,
    name: json['name']! as String,
  );

  final String id;
  final String slug;
  final String name;

  @override
  bool operator ==(Object other) =>
      other is Department &&
      other.id == id &&
      other.slug == slug &&
      other.name == name;

  @override
  int get hashCode => Object.hash(id, slug, name);
}
