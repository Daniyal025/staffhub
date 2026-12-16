import 'package:dio/dio.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:staffhub_mobile/core/api/api_providers.dart';
import 'package:staffhub_mobile/core/api/failure_from_error.dart';
import 'package:staffhub_mobile/core/api/paged.dart';
import 'package:staffhub_mobile/core/result/failure.dart';
import 'package:staffhub_mobile/core/result/result.dart';
import 'package:staffhub_mobile/features/posts/models/post.dart';

/// How many posts one page holds.
const postsPageSize = 20;

/// Reads posts.
class PostsRepository {
  const new(this._dio);

  final Dio _dio;

  /// One page of published posts, newest first, pinned ones on top.
  Future<Result<Paged<PostSummary>, Failure>> feed({
    PostKind? kind,
    String? q,
    int page = 1,
  }) => guard(() async {
    final response = await _dio.get<Map<String, Object?>>(
      '/api/v1/posts',
      queryParameters: {
        'page': page,
        'pageSize': postsPageSize,
        'kind': ?kind?.name,
        if (q != null && q.trim().isNotEmpty) 'q': q.trim(),
      },
    );
    return Paged.fromJson(response.data!, PostSummary.fromJson);
  });

  /// One post, with its body.
  Future<Result<PostDetail, Failure>> post(String id) => guard(() async {
    final response = await _dio.get<Map<String, Object?>>(
      '/api/v1/posts/${Uri.encodeComponent(id)}',
    );
    return PostDetail.fromJson(response.data!);
  });

  /// Records that this person has read the post; answers with when.
  Future<Result<DateTime, Failure>> acknowledge(String id) => guard(() async {
    final response = await _dio.post<Map<String, Object?>>(
      '/api/v1/posts/${Uri.encodeComponent(id)}/acknowledge',
    );
    return DateTime.parse(response.data!['acknowledgedAt']! as String);
  });
}

final postsRepositoryProvider = Provider<PostsRepository>(
  (ref) => PostsRepository(ref.watch(apiDioProvider)),
);
