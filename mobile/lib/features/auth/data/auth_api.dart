import 'package:dio/dio.dart';
import 'package:staffhub_mobile/features/auth/models/session.dart';

/// The session routes, called without a session.
class AuthApi {
  const new(this._dio);

  final Dio _dio;

  Future<AuthBody> login({
    required String workspace,
    required String email,
    required String password,
  }) async {
    final response = await _dio.post<Map<String, Object?>>(
      '/api/v1/auth/login',
      data: {'workspace': workspace, 'email': email, 'password': password},
    );
    return authBodyFromJson(response.data!);
  }

  Future<AuthBody> refresh(String refreshToken) async {
    final response = await _dio.post<Map<String, Object?>>(
      '/api/v1/auth/refresh',
      data: {'refreshToken': refreshToken},
    );
    return authBodyFromJson(response.data!);
  }

  Future<void> logout(String refreshToken) => _dio.post<void>(
    '/api/v1/auth/logout',
    data: {'refreshToken': refreshToken},
  );
}
