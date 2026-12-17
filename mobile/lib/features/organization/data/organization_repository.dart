import 'package:dio/dio.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:staffhub_mobile/core/api/api_providers.dart';
import 'package:staffhub_mobile/core/api/failure_from_error.dart';
import 'package:staffhub_mobile/core/result/failure.dart';
import 'package:staffhub_mobile/core/result/result.dart';
import 'package:staffhub_mobile/features/organization/models/organization.dart';

/// Reads the signed-in person's workspace.
class OrganizationRepository {
  const new(this._dio);

  final Dio _dio;

  /// The workspace, with its demo status and closing time.
  Future<Result<Organization, Failure>> fetch() => guard(() async {
    final response = await _dio.get<Map<String, Object?>>(
      '/api/v1/organization',
    );
    return Organization.fromJson(response.data!);
  });
}

final organizationRepositoryProvider = Provider<OrganizationRepository>(
  (ref) => OrganizationRepository(ref.watch(apiDioProvider)),
);
