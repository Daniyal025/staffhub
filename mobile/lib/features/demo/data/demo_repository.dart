import 'package:dio/dio.dart';
import 'package:flutter/foundation.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:staffhub_mobile/core/api/api_providers.dart';
import 'package:staffhub_mobile/core/api/failure_from_error.dart';
import 'package:staffhub_mobile/core/result/failure.dart';
import 'package:staffhub_mobile/core/result/result.dart';
import 'package:staffhub_mobile/features/auth/models/session.dart';

/// The demo workspace a new demo session belongs to.
@immutable
class DemoWorkspace {
  const new({required this.slug, required this.name, required this.expiresAt});

  factory fromJson(Map<String, Object?> json) => DemoWorkspace(
    slug: json['slug']! as String,
    name: json['name']! as String,
    expiresAt: DateTime.parse(json['expiresAt']! as String),
  );

  final String slug;
  final String name;
  final DateTime expiresAt;
}

typedef DemoStart = ({
  Session session,
  SessionTokens tokens,
  DemoWorkspace workspace,
});

/// Starts demo workspaces.
class DemoRepository {
  const new(this._dio);

  final Dio _dio;

  /// Creates a demo workspace and a session for its owner.
  Future<Result<DemoStart, Failure>> create(String turnstileToken) =>
      guard(() async {
        final response = await _dio.post<Map<String, Object?>>(
          '/api/v1/sandboxes',
          data: {'turnstileToken': turnstileToken},
        );
        final body = response.data!;
        final auth = authBodyFromJson(body);
        final workspace = DemoWorkspace.fromJson(
          body['workspace']! as Map<String, Object?>,
        );
        return (
          session: Session(
            user: auth.user,
            workspaceSlug: workspace.slug,
            isDemo: true,
          ),
          tokens: auth.tokens,
          workspace: workspace,
        );
      });
}

final demoRepositoryProvider = Provider<DemoRepository>(
  (ref) => DemoRepository(ref.watch(bareDioProvider)),
);
