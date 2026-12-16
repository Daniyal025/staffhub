import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import 'package:material_ui/material_ui.dart';
import 'package:staffhub_mobile/app/routes.dart';
import 'package:staffhub_mobile/core/clock/clock.dart';
import 'package:staffhub_mobile/core/formatting/dates.dart';
import 'package:staffhub_mobile/core/theme/staffhub_tokens.dart';
import 'package:staffhub_mobile/features/posts/models/post.dart';
import 'package:staffhub_mobile/l10n/gen/app_localizations.dart';

/// One post in a feed.
class PostTile extends ConsumerWidget {
  const new(this.post, {super.key});

  final PostSummary post;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final l10n = AppLocalizations.of(context);
    final tokens = context.tokens;
    final text = Theme.of(context).textTheme;
    final now = ref.watch(clockProvider).now();
    final meta = [
      if (post.kind == PostKind.announcement) l10n.postKindAnnouncement,
      ?post.department?.name,
      formatPostDate(post.publishedAt, now, l10n),
    ].join(', ');
    return ListTile(
      onTap: () => context.push(Routes.postPath(post.id)),
      title: Text(post.title, style: text.titleMedium),
      subtitle: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          if (post.isPinned)
            Padding(
              padding: const EdgeInsetsDirectional.only(top: 4),
              child: Row(
                mainAxisSize: MainAxisSize.min,
                children: [
                  Icon(
                    Icons.push_pin_outlined,
                    size: 16,
                    color: tokens.primary,
                  ),
                  const SizedBox(width: 4),
                  Text(l10n.postPinned),
                ],
              ),
            ),
          if (post.summary.isNotEmpty)
            Padding(
              padding: const EdgeInsetsDirectional.only(top: 4),
              child: Text(
                post.summary,
                maxLines: 2,
                overflow: TextOverflow.ellipsis,
              ),
            ),
          Padding(
            padding: const EdgeInsetsDirectional.only(top: 4),
            child: Text(
              meta,
              style: text.bodySmall?.copyWith(color: tokens.inkMuted),
            ),
          ),
        ],
      ),
    );
  }
}
