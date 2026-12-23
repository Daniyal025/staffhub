import 'dart:async';

import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import 'package:material_ui/material_ui.dart';
import 'package:staffhub_mobile/app/routes.dart';
import 'package:staffhub_mobile/core/l10n/failure_message.dart';
import 'package:staffhub_mobile/core/theme/staffhub_tokens.dart';
import 'package:staffhub_mobile/core/validation/search.dart';
import 'package:staffhub_mobile/core/widgets/async_body.dart';
import 'package:staffhub_mobile/core/widgets/headered_list.dart';
import 'package:staffhub_mobile/features/auth/roles.dart';
import 'package:staffhub_mobile/features/posts/feed_notifier.dart';
import 'package:staffhub_mobile/features/posts/models/post.dart';
import 'package:staffhub_mobile/features/posts/ui/post_tile.dart';
import 'package:staffhub_mobile/l10n/gen/app_localizations.dart';

/// How long typing must pause before a search is sent.
const searchDebounce = Duration(milliseconds: 300);

/// News and announcements, filtered and searchable.
class NewsScreen extends ConsumerStatefulWidget {
  const new({super.key});

  @override
  ConsumerState<NewsScreen> createState() => _NewsScreenState();
}

class _NewsScreenState extends ConsumerState<NewsScreen> {
  final _search = TextEditingController();
  Timer? _debounce;

  @override
  void dispose() {
    _debounce?.cancel();
    _search.dispose();
    super.dispose();
  }

  void _searchChanged(String text) {
    _debounce?.cancel();
    _debounce = Timer(
      searchDebounce,
      () => ref.read(newsQueryProvider.notifier).search(text),
    );
  }

  void _clearSearch() {
    _debounce?.cancel();
    _search.clear();
    ref.read(newsQueryProvider.notifier).search('');
  }

  @override
  Widget build(BuildContext context) {
    final l10n = AppLocalizations.of(context);
    final query = ref.watch(newsQueryProvider);
    final gutter = context.tokens.gutterNarrow;
    return Scaffold(
      floatingActionButton: ref.watch(isAdminProvider)
          ? FloatingActionButton.extended(
              onPressed: () => unawaited(context.push(Routes.newAnnouncement)),
              icon: const Icon(Icons.campaign_outlined),
              label: Text(l10n.announcementNew),
            )
          : null,
      body: _Feed(
        query: query,
        onClearSearch: _clearSearch,
        header: Padding(
          padding: EdgeInsetsDirectional.fromSTEB(gutter, gutter, gutter, 8),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              SegmentedButton<String>(
                showSelectedIcon: false,
                segments: [
                  ButtonSegment(value: 'all', label: Text(l10n.newsFilterAll)),
                  ButtonSegment(
                    value: PostKind.announcement.name,
                    label: Text(l10n.newsFilterAnnouncements),
                  ),
                  ButtonSegment(
                    value: PostKind.news.name,
                    label: Text(l10n.newsFilterNews),
                  ),
                ],
                selected: {query.kind?.name ?? 'all'},
                onSelectionChanged: (selected) => ref
                    .read(newsQueryProvider.notifier)
                    .showKind(
                      PostKind.values
                          .where((k) => k.name == selected.single)
                          .firstOrNull,
                    ),
              ),
              const SizedBox(height: 12),
              TextField(
                maxLength: maxSearchLength,
                controller: _search,
                textInputAction: TextInputAction.search,
                decoration: InputDecoration(
                  labelText: l10n.newsSearch,
                  counterText: '',
                  prefixIcon: const Icon(Icons.search),
                ),
                onChanged: _searchChanged,
              ),
            ],
          ),
        ),
      ),
    );
  }
}

class _Feed extends ConsumerWidget {
  const new({
    required this.query,
    required this.onClearSearch,
    required this.header,
  });

  final FeedQuery query;
  final VoidCallback onClearSearch;
  final Widget header;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final provider = feedProvider(query);
    return HeaderedList<FeedState>(
      header: header,
      value: ref.watch(provider),
      onRetry: () => ref.invalidate(provider),
      isEmpty: (feed) => feed.items.isEmpty,
      empty: _EmptyFeed(searching: query.q.isNotEmpty, onClear: onClearSearch),
      onRefresh: () => ref.read(provider.notifier).refresh(),
      onNearEnd: () => unawaited(ref.read(provider.notifier).loadMore()),
      itemCount: (feed) => feed.items.length + 1,
      itemBuilder: (context, feed, index) => index < feed.items.length
          ? PostTile(feed.items[index])
          : _FeedFooter(feed: feed, query: query),
    );
  }
}

class _FeedFooter extends ConsumerWidget {
  const new({required this.feed, required this.query});

  final FeedState feed;
  final FeedQuery query;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final failure = feed.loadMoreFailure;
    if (failure != null) {
      return ErrorPanel(
        message: failureMessage(failure, AppLocalizations.of(context)),
        onRetry: () =>
            unawaited(ref.read(feedProvider(query).notifier).loadMore()),
      );
    }
    // Room for the New announcement button to sit clear of the last post.
    if (!feed.hasMore) return const SizedBox(height: 96);
    return const Padding(
      padding: EdgeInsets.all(16),
      child: Center(child: CircularProgressIndicator()),
    );
  }
}

class _EmptyFeed extends StatelessWidget {
  const new({required this.searching, required this.onClear});

  final bool searching;
  final VoidCallback onClear;

  @override
  Widget build(BuildContext context) {
    final l10n = AppLocalizations.of(context);
    return Center(
      child: Padding(
        padding: EdgeInsets.all(context.tokens.spacePanel),
        child: Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            Text(
              searching ? l10n.newsEmptySearch : l10n.newsEmpty,
              textAlign: TextAlign.center,
            ),
            if (searching) ...[
              const SizedBox(height: 12),
              TextButton(
                onPressed: onClear,
                child: Text(l10n.actionClearSearch),
              ),
            ],
          ],
        ),
      ),
    );
  }
}
