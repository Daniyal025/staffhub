import 'package:dio/dio.dart';
import 'package:flutter/foundation.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:staffhub_mobile/core/api/api_providers.dart';
import 'package:staffhub_mobile/core/api/failure_from_error.dart';
import 'package:staffhub_mobile/core/json.dart';
import 'package:staffhub_mobile/core/result/failure.dart';
import 'package:staffhub_mobile/core/result/result.dart';

/// An announcement that was saved: its id, and why publishing it failed, if
/// it did (the draft then waits in the web editor).
@immutable
class AnnouncementOutcome {
  const new({required this.postId, this.publishFailure});

  final String postId;
  final Failure? publishFailure;
}

/// Writes posts as an admin.
class PostAdminRepository {
  const new(this._dio);

  final Dio _dio;

  /// Saves an announcement as a draft, then publishes it now. Answers
  /// `Err` when the draft could not be saved.
  Future<Result<AnnouncementOutcome, Failure>> publishAnnouncement({
    required String title,
    String? summary,
    String? bodyMd,
    String? departmentId,
    bool isPinned = false,
    bool requiresAck = false,
  }) async {
    final created = await guard(() async {
      final response = await _dio.post<Json>(
        '/api/v1/admin/posts',
        data: {
          'kind': 'announcement',
          'title': title,
          'summary': ?summary,
          'bodyMd': ?bodyMd,
          'departmentId': departmentId,
          'isPinned': isPinned,
          'requiresAck': requiresAck,
        },
      );
      return response.data!['id']! as String;
    });
    final String id;
    switch (created) {
      case Err(:final failure):
        return Err(failure);
      case Ok(:final value):
        id = value;
    }
    final published = await guard(
      () => _dio.post<Json>(
        '/api/v1/admin/posts/${Uri.encodeComponent(id)}/publish',
      ),
    );
    return Ok(
      AnnouncementOutcome(
        postId: id,
        publishFailure: switch (published) {
          Err(:final failure) => failure,
          Ok() => null,
        },
      ),
    );
  }
}

final Provider<PostAdminRepository> postAdminRepositoryProvider =
    Provider<PostAdminRepository>(
      (ref) => PostAdminRepository(ref.watch(apiDioProvider)),
    );
