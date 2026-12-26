import 'dart:async';

import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import 'package:material_ui/material_ui.dart';
import 'package:staffhub_mobile/app/routes.dart';
import 'package:staffhub_mobile/core/l10n/failure_message.dart';
import 'package:staffhub_mobile/core/theme/staffhub_tokens.dart';
import 'package:staffhub_mobile/features/directory/directory_notifier.dart';
import 'package:staffhub_mobile/features/directory/models/department.dart';
import 'package:staffhub_mobile/features/posts/new_announcement_notifier.dart';
import 'package:staffhub_mobile/l10n/gen/app_localizations.dart';

/// Writes and publishes an announcement in one go. Anything more (a cover,
/// a schedule, editing) is the web editor's.
class NewAnnouncementScreen extends ConsumerWidget {
  const new({super.key});

  Future<void> _publish(BuildContext context, WidgetRef ref) async {
    final l10n = AppLocalizations.of(context);
    final messenger = ScaffoldMessenger.of(context);
    final router = GoRouter.of(context);
    final outcome = await ref.read(newAnnouncementProvider.notifier).submit();
    if (outcome == null || !context.mounted) return;
    if (router.canPop()) {
      router.pop();
    } else {
      router.go(Routes.news);
    }
    final failure = outcome.publishFailure;
    messenger
      ..hideCurrentSnackBar()
      ..showSnackBar(
        SnackBar(
          content: Text(
            failure == null
                ? l10n.announcementPublished
                : l10n.announcementDraftOnly(failureMessage(failure, l10n)),
          ),
        ),
      );
  }

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final l10n = AppLocalizations.of(context);
    final form = ref.watch(newAnnouncementProvider);
    final notifier = ref.read(newAnnouncementProvider.notifier);
    final departments =
        ref.watch(departmentsProvider).value ?? const <Department>[];
    final failure = form.submit.failure;
    return Scaffold(
      appBar: AppBar(title: Text(l10n.announcementTitle)),
      body: ListView(
        padding: EdgeInsets.all(context.tokens.gutterNarrow),
        children: [
          TextField(
            maxLength: maxAnnouncementTitleLength,
            decoration: InputDecoration(labelText: l10n.announcementFieldTitle),
            onChanged: notifier.setTitle,
          ),
          const SizedBox(height: 8),
          TextField(
            maxLength: maxAnnouncementSummaryLength,
            minLines: 1,
            maxLines: 3,
            decoration: InputDecoration(
              labelText: l10n.announcementFieldSummary,
            ),
            onChanged: notifier.setSummary,
          ),
          const SizedBox(height: 8),
          TextField(
            minLines: 4,
            maxLines: 12,
            decoration: InputDecoration(
              labelText: l10n.announcementFieldMessage,
              helperText: l10n.announcementMarkdownHelp,
              alignLabelWithHint: true,
            ),
            onChanged: notifier.setBody,
          ),
          const SizedBox(height: 16),
          InputDecorator(
            decoration: InputDecoration(labelText: l10n.announcementAudience),
            child: DropdownButtonHideUnderline(
              child: DropdownButton<String?>(
                value: form.departmentId,
                isExpanded: true,
                isDense: true,
                items: [
                  DropdownMenuItem(child: Text(l10n.announcementEveryone)),
                  for (final department in departments)
                    DropdownMenuItem(
                      value: department.id,
                      child: Text(department.name),
                    ),
                ],
                onChanged: notifier.setDepartment,
              ),
            ),
          ),
          const SizedBox(height: 8),
          SwitchListTile(
            contentPadding: EdgeInsets.zero,
            title: Text(l10n.announcementPin),
            value: form.isPinned,
            onChanged: (value) => notifier.setPinned(value: value),
          ),
          SwitchListTile(
            contentPadding: EdgeInsets.zero,
            title: Text(l10n.announcementAskAck),
            value: form.requiresAck,
            onChanged: (value) => notifier.setRequiresAck(value: value),
          ),
          const SizedBox(height: 16),
          FilledButton(
            onPressed: form.canSubmit
                ? () => unawaited(_publish(context, ref))
                : null,
            child: Text(l10n.announcementPublish),
          ),
          if (failure != null)
            Padding(
              padding: const EdgeInsetsDirectional.only(top: 12),
              child: Semantics(
                liveRegion: true,
                child: Text(
                  failureMessage(failure, l10n),
                  style: TextStyle(color: context.tokens.danger),
                ),
              ),
            ),
        ],
      ),
    );
  }
}
