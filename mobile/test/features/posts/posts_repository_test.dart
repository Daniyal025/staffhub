import 'package:flutter_test/flutter_test.dart';
import 'package:staffhub_mobile/core/api/paged.dart';
import 'package:staffhub_mobile/core/result/failure.dart';
import 'package:staffhub_mobile/core/result/result.dart';
import 'package:staffhub_mobile/features/posts/data/posts_repository.dart';
import 'package:staffhub_mobile/features/posts/models/post.dart';

import '../../support/contracts.dart';
import '../../support/fake_adapter.dart';

void main() {
  test('decodes the feed and detail contract fixtures', () {
    final feed = Paged.fromJson(contract('posts-feed'), PostSummary.fromJson);
    expect(feed.total, 17);
    final first = feed.items.first;
    expect(first.kind, PostKind.announcement);
    expect(first.author?.fullName, 'Alex Morgan');
    expect(first.isPinned, isTrue);
    expect(first.publishedAt, DateTime.utc(2026, 12, 7, 13, 56));
    expect(
      feed.items.firstWhere((p) => p.department != null).department!.name,
      'IT Services',
    );
    final detail = PostDetail.fromJson(contract('post-detail'));
    expect(detail.summary.title, 'Welcome to the staff intranet');
    expect(detail.bodyMd, isNotEmpty);
  });

  test('feed sends the kind, search and page', () async {
    final adapter = FakeAdapter()
      ..reply('GET /api/v1/posts', 200, contract('posts-feed'));
    final result = await PostsRepository(fakeDio(adapter))
        .feed(kind: PostKind.announcement, q: 'flu', page: 2);
    expect(result, isA<Ok<Paged<PostSummary>, Failure>>());
    expect(adapter.requests.single.uri.queryParameters, {
      'page': '2',
      'pageSize': '20',
      'kind': 'announcement',
      'q': 'flu',
    });
  });

  test(
    'acknowledge posts to the post and reads when it was recorded',
    () async {
      // The API answers {acknowledgedAt}, not the post (AcknowledgementResult).
      final adapter = FakeAdapter()
        ..reply('POST /api/v1/posts/p1/acknowledge', 200, {
          'acknowledgedAt': '2026-12-16T10:00:00.000Z',
        });
      final result = await PostsRepository(fakeDio(adapter)).acknowledge('p1');
      expect(
        (result as Ok<DateTime, Failure>).value,
        DateTime.utc(2026, 12, 16, 10),
      );
      expect(adapter.count('POST /api/v1/posts/p1/acknowledge'), 1);
    },
  );

  test('post reads one post', () async {
    final adapter = FakeAdapter()
      ..reply('GET /api/v1/posts/p1', 200, contract('post-detail'));
    final result = await PostsRepository(fakeDio(adapter)).post('p1');
    expect(result, isA<Ok<PostDetail, Failure>>());
  });

  test('a feed item with no author decodes', () {
    final items = contract('posts-feed')['items']! as List<Object?>;
    final item = PostSummary.fromJson({
      ...items.first! as Map<String, Object?>,
      'author': null,
    });
    expect(item.author, isNull);
  });
}
