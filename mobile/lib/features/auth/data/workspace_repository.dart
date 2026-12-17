import 'package:dio/dio.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:staffhub_mobile/core/api/api_providers.dart';
import 'package:staffhub_mobile/core/api/failure_from_error.dart';
import 'package:staffhub_mobile/core/result/failure.dart';
import 'package:staffhub_mobile/core/result/result.dart';
import 'package:staffhub_mobile/core/storage/workspace_prefs.dart';

/// The public workspace routes, used before anyone is signed in.
class WorkspaceRepository {
  const new(this._dio);

  final Dio _dio;

  /// The workspace called [slug], or WORKSPACE_NOT_FOUND.
  Future<Result<RememberedWorkspace, Failure>> lookUp(String slug) =>
      guard(() async {
        final response = await _dio.get<Map<String, Object?>>(
          '/api/v1/workspaces/${Uri.encodeComponent(slug)}',
        );
        final body = response.data!;
        return RememberedWorkspace(
          slug: body['slug']! as String,
          name: body['name']! as String,
        );
      });

  /// Emails [email] the workspaces it belongs to. Answers the same either way.
  Future<Result<void, Failure>> findWorkspaces(String email) => guard(
    () => _dio.post<void>('/api/v1/workspaces/find', data: {'email': email}),
  );

  /// Emails a set-password link if [email] has an account in [workspace].
  Future<Result<void, Failure>> requestPasswordReset({
    required String workspace,
    required String email,
  }) => guard(
    () => _dio.post<void>(
      '/api/v1/auth/forgot-password',
      data: {'workspace': workspace, 'email': email},
    ),
  );
}

final workspaceRepositoryProvider = Provider<WorkspaceRepository>(
  (ref) => WorkspaceRepository(ref.watch(bareDioProvider)),
);

/// The workspace sign-in is for, if one is remembered.
final FutureProvider<RememberedWorkspace?> rememberedWorkspaceProvider =
    FutureProvider.autoDispose<RememberedWorkspace?>(
      (ref) => ref.watch(workspacePrefsProvider).read(),
    );
