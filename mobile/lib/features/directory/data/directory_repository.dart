import 'package:dio/dio.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:staffhub_mobile/core/api/api_providers.dart';
import 'package:staffhub_mobile/core/api/failure_from_error.dart';
import 'package:staffhub_mobile/core/api/paged.dart';
import 'package:staffhub_mobile/core/json.dart';
import 'package:staffhub_mobile/core/result/failure.dart';
import 'package:staffhub_mobile/core/result/result.dart';
import 'package:staffhub_mobile/features/directory/models/department.dart';
import 'package:staffhub_mobile/features/directory/models/person.dart';

/// How many people one page holds.
const peoplePageSize = 20;

/// Reads the staff directory.
class DirectoryRepository {
  const new(this._dio);

  final Dio _dio;

  /// One page of active people, by name.
  Future<Result<Paged<DirectoryPerson>, Failure>> people({
    String? q,
    String? departmentId,
    int page = 1,
  }) => guard(() async {
    final response = await _dio.get<Json>(
      '/api/v1/directory',
      queryParameters: {
        'page': page,
        'pageSize': peoplePageSize,
        if (q != null && q.trim().isNotEmpty) 'q': q.trim(),
        'departmentId': ?departmentId,
      },
    );
    return Paged.fromJson(response.data!, DirectoryPerson.fromJson);
  });

  /// One person's profile, with their manager and direct reports.
  Future<Result<PersonProfile, Failure>> person(String id) => guard(() async {
    final response = await _dio.get<Json>(
      '/api/v1/directory/${Uri.encodeComponent(id)}',
    );
    return PersonProfile.fromJson(response.data!);
  });

  /// Every department, for the filter.
  Future<Result<List<Department>, Failure>> departments() => guard(() async {
    final response = await _dio.get<Json>('/api/v1/departments');
    return jsonList(response.data!, 'items', Department.fromJson);
  });
}

final directoryRepositoryProvider = Provider<DirectoryRepository>(
  (ref) => DirectoryRepository(ref.watch(apiDioProvider)),
);
