import 'dart:async';

import 'package:cached_network_image/cached_network_image.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:material_ui/material_ui.dart';
import 'package:staffhub_mobile/core/clock/clock.dart';
import 'package:staffhub_mobile/core/config/app_config.dart';
import 'package:staffhub_mobile/core/formatting/dates.dart';
import 'package:staffhub_mobile/core/l10n/failure_message.dart';
import 'package:staffhub_mobile/core/models/user_summary.dart';
import 'package:staffhub_mobile/core/theme/staffhub_tokens.dart';
import 'package:staffhub_mobile/core/widgets/async_body.dart';
import 'package:staffhub_mobile/core/widgets/media_url.dart';
import 'package:staffhub_mobile/core/widgets/person_avatar.dart';
import 'package:staffhub_mobile/features/posts/models/post.dart';
import 'package:staffhub_mobile/features/posts/post_notifier.dart';
import 'package:staffhub_mobile/features/posts/ui/post_body.dart';
import 'package:staffhub_mobile/l10n/gen/app_localizations.dart';

/// One post, with "I've read this" when it asks for acknowledgement.
class PostScreen extends ConsumerWidget {
  const new({required this.postId, super.key});

  final String postId;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final provider = postProvider(postId);
    final value = ref.watch(provider);
    final view = value.value;
    return Scaffold(
      appBar: AppBar(),
      body: AsyncBody<PostView>(
        value: value,
        onRetry: () => ref.invalidate(provider),
        data: (view) => _PostContent(view.detail.summary, view.detail.bodyMd),
      ),
      bottomNavigationBar: view == null || !view.detail.summary.requiresAck
          ? null
          : _AcknowledgeBar(postId: postId, view: view),
    );
  }
}

class _PostContent extends ConsumerWidget {
  const new(this.post, this.bodyMd);

  final PostSummary post;
  final String bodyMd;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final l10n = AppLocalizations.of(context);
    final tokens = context.tokens;
    final text = Theme.of(context).textTheme;
    final now = ref.watch(clockProvider).now();
    final cover = resolveMediaUrl(
      post.coverUrl,
      ref.watch(appConfigProvider).apiUrl,
    );
    return SingleChildScrollView(
      padding: EdgeInsets.all(tokens.gutterNarrow),
      child: Center(
        child: ConstrainedBox(
          constraints: const BoxConstraints(maxWidth: 720),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              Semantics(
                container: true,
                header: true,
                child: Text(post.title, style: text.headlineSmall),
              ),
              const SizedBox(height: 12),
              _Byline(
                author: post.author,
                published: formatPostDate(post.publishedAt, now, l10n),
              ),
              if (cover != null) ...[
                const SizedBox(height: 16),
                ClipRRect(
                  borderRadius: BorderRadius.circular(tokens.radiusPanel),
                  child: CachedNetworkImage(
                    imageUrl: cover.toString(),
                    fit: BoxFit.cover,
                    errorWidget: (_, _, _) => const SizedBox.shrink(),
                  ),
                ),
              ],
              const SizedBox(height: 16),
              PostBody(bodyMd: bodyMd),
            ],
          ),
        ),
      ),
    );
  }
}

class _AcknowledgeBar extends ConsumerWidget {
  const new({required this.postId, required this.view});

  final String postId;
  final PostView view;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final l10n = AppLocalizations.of(context);
    final tokens = context.tokens;
    final acknowledgedAt = view.detail.summary.acknowledgedAt;
    final failure = view.failure;
    return Material(
      color: tokens.surface,
      elevation: 3,
      child: SafeArea(
        top: false,
        child: Padding(
          padding: EdgeInsets.all(tokens.gutterNarrow),
          child: acknowledgedAt != null
              ? Semantics(
                  liveRegion: true,
                  child: Row(
                    children: [
                      Icon(Icons.check_circle_outline, color: tokens.success),
                      const SizedBox(width: 12),
                      Expanded(
                        child: Text(
                          l10n.postAcknowledged(
                            formatDate(acknowledgedAt, l10n.localeName),
                          ),
                        ),
                      ),
                    ],
                  ),
                )
              : Column(
                  mainAxisSize: MainAxisSize.min,
                  crossAxisAlignment: CrossAxisAlignment.stretch,
                  children: [
                    if (failure != null) ...[
                      Text(
                        failureMessage(failure, l10n),
                        style: TextStyle(color: tokens.danger),
                      ),
                      const SizedBox(height: 8),
                    ],
                    FilledButton(
                      onPressed: view.acknowledging
                          ? null
                          : () => unawaited(
                              ref
                                  .read(postProvider(postId).notifier)
                                  .acknowledge(),
                            ),
                      child: Text(l10n.postAcknowledge),
                    ),
                  ],
                ),
        ),
      ),
    );
  }
}

/// Who wrote the post and when; just when once the author is gone.
class _Byline extends StatelessWidget {
  const new({required this.author, required this.published});

  final UserSummary? author;
  final String published;

  @override
  Widget build(BuildContext context) {
    final text = Theme.of(context).textTheme;
    final muted = text.bodySmall?.copyWith(color: context.tokens.inkMuted);
    final author = this.author;
    if (author == null) return Text(published, style: muted);
    return Row(
      children: [
        PersonAvatar(fullName: author.fullName, avatarUrl: author.avatarUrl),
        const SizedBox(width: 12),
        Expanded(
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Text(author.fullName, style: text.titleSmall),
              Text([?author.jobTitle, published].join(', '), style: muted),
            ],
          ),
        ),
      ],
    );
  }
}
