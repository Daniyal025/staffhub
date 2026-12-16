import 'package:dio/dio.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:staffhub_mobile/core/api/api_providers.dart';
import 'package:staffhub_mobile/core/api/failure_from_error.dart';
import 'package:staffhub_mobile/core/result/failure.dart';
import 'package:staffhub_mobile/core/result/result.dart';
import 'package:staffhub_mobile/features/auth/models/session.dart';

/// The two people a demo workspace lets you be.
enum DemoPersona { employee, admin }

typedef PersonaSwitch = ({Session session, SessionTokens tokens});

/// Switches who you are inside a demo workspace.
class PersonaRepository {
  const new(this._dio);

  final Dio _dio;

  /// Signs in as [persona] in the same demo workspace, [workspaceSlug].
  Future<Result<PersonaSwitch, Failure>> switchTo(
    DemoPersona persona, {
    required String workspaceSlug,
  }) => guard(() async {
    final response = await _dio.post<Map<String, Object?>>(
      '/api/v1/sandbox/persona',
      data: {'persona': persona.name},
      options: Options(headers: clientTypeHeader),
    );
    final auth = authBodyFromJson(response.data!);
    return (
      session: Session(
        user: auth.user,
        workspaceSlug: workspaceSlug,
        isDemo: true,
      ),
      tokens: auth.tokens,
    );
  });
}

final personaRepositoryProvider = Provider<PersonaRepository>(
  (ref) => PersonaRepository(ref.watch(apiDioProvider)),
);
