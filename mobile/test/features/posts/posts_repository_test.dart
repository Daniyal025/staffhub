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
    expect(first.author.fullName, 'Alex Morgan');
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
}
