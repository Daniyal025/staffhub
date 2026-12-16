import 'dart:async';

import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import 'package:material_ui/material_ui.dart';
import 'package:staffhub_mobile/core/clock/clock.dart';
import 'package:staffhub_mobile/core/formatting/dates.dart';
import 'package:staffhub_mobile/core/l10n/failure_message.dart';
import 'package:staffhub_mobile/core/result/failure.dart';
import 'package:staffhub_mobile/core/theme/staffhub_tokens.dart';
import 'package:staffhub_mobile/core/widgets/async_body.dart';
import 'package:staffhub_mobile/features/notifications/models/app_notification.dart';
import 'package:staffhub_mobile/features/notifications/notification_links.dart';
import 'package:staffhub_mobile/features/notifications/notifications_notifier.dart';
import 'package:staffhub_mobile/l10n/gen/app_localizations.dart';

/// This person's notifications, newest first.
class NotificationsScreen extends ConsumerWidget {
  const new({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final l10n = AppLocalizations.of(context);
    final unreadOnly = ref.watch(unreadOnlyProvider);
    final provider = notificationsProvider(unreadOnly);
    return Scaffold(
      appBar: AppBar(
        title: Text(l10n.notificationsTitle),
        actions: [
          IconButton(
            tooltip: l10n.notificationsMarkAllRead,
            icon: const Icon(Icons.done_all),
            onPressed: () async {
              final failure = await ref.read(provider.notifier).markAllRead();
              if (context.mounted) _showFailure(context, failure);
            },
          ),
        ],
      ),
      body: Column(
        children: [
          SwitchListTile(
            title: Text(l10n.notificationsUnreadOnly),
            value: unreadOnly,
            onChanged: (value) =>
                ref.read(unreadOnlyProvider.notifier).unreadOnly = value,
          ),
          Expanded(child: _List(unreadOnly: unreadOnly)),
        ],
      ),
    );
  }
}

void _showFailure(BuildContext context, Failure? failure) {
  if (failure == null) return;
  _snack(context, failureMessage(failure, AppLocalizations.of(context)));
}

void _snack(BuildContext context, String text) {
  ScaffoldMessenger.of(context)
    ..hideCurrentSnackBar()
    ..showSnackBar(SnackBar(content: Text(text)));
}

class _List extends ConsumerWidget {
  const new({required this.unreadOnly});

  final bool unreadOnly;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final l10n = AppLocalizations.of(context);
    final provider = notificationsProvider(unreadOnly);
    return AsyncBody<NotificationsState>(
      value: ref.watch(provider),
      onRetry: () => ref.invalidate(provider),
      isEmpty: (state) => state.items.isEmpty,
      empty: Center(
        child: Padding(
          padding: EdgeInsets.all(context.tokens.spacePanel),
          child: Text(l10n.notificationsEmpty, textAlign: TextAlign.center),
        ),
      ),
      data: (state) => RefreshIndicator(
        onRefresh: () => ref.read(provider.notifier).refresh(),
        child: NotificationListener<ScrollNotification>(
          onNotification: (note) {
            if (note.metrics.extentAfter < 400) {
              unawaited(ref.read(provider.notifier).loadMore());
            }
            return false;
          },
          child: ListView.builder(
            physics: const AlwaysScrollableScrollPhysics(),
            itemCount: state.items.length + 1,
            itemBuilder: (context, index) => index < state.items.length
                ? _NotificationTile(state.items[index], unreadOnly: unreadOnly)
                : _Footer(state: state, unreadOnly: unreadOnly),
          ),
        ),
      ),
    );
  }
}

class _NotificationTile extends ConsumerWidget {
  const new(this.notification, {required this.unreadOnly});

  final AppNotification notification;
  final bool unreadOnly;

  Future<void> _open(BuildContext context, WidgetRef ref) async {
    final l10n = AppLocalizations.of(context);
    final route = appRouteForLink(notification.link);
    if (route == null) _snack(context, l10n.notificationsOnWeb);
    if (route != null) unawaited(context.push(route));
    final failure = await ref
        .read(notificationsProvider(unreadOnly).notifier)
        .markRead(notification);
    if (context.mounted) _showFailure(context, failure);
  }

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final l10n = AppLocalizations.of(context);
    final unread = notification.isUnread;
    final body = notification.body;
    final when = formatPostDate(
      notification.createdAt,
      ref.watch(clockProvider).now(),
      l10n,
    );
    return ListTile(
      leading: SizedBox(
        width: 12,
        child: unread
            ? Semantics(
                label: l10n.notificationsUnread,
                child: Icon(
                  Icons.circle,
                  size: 10,
                  color: Theme.of(context).colorScheme.primary,
                ),
              )
            : null,
      ),
      title: Text(
        notification.title,
        style: unread ? const TextStyle(fontWeight: FontWeight.w600) : null,
      ),
      subtitle: Text([?body, when].join('\n')),
      isThreeLine: body != null,
      onTap: () => unawaited(_open(context, ref)),
    );
  }
}

class _Footer extends ConsumerWidget {
  const new({required this.state, required this.unreadOnly});

  final NotificationsState state;
  final bool unreadOnly;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final failure = state.loadMoreFailure;
    if (failure != null) {
      return ErrorPanel(
        message: failureMessage(failure, AppLocalizations.of(context)),
        onRetry: () => unawaited(
          ref.read(notificationsProvider(unreadOnly).notifier).loadMore(),
        ),
      );
    }
    if (!state.hasMore) return const SizedBox(height: 24);
    return const Padding(
      padding: EdgeInsets.all(16),
      child: Center(child: CircularProgressIndicator()),
    );
  }
}
