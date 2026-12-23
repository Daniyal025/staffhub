import 'dart:async';

import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import 'package:material_ui/material_ui.dart';
import 'package:staffhub_mobile/app/routes.dart';
import 'package:staffhub_mobile/core/formatting/file_size.dart';
import 'package:staffhub_mobile/core/l10n/failure_message.dart';
import 'package:staffhub_mobile/core/platform/file_picker_service.dart';
import 'package:staffhub_mobile/core/theme/staffhub_tokens.dart';
import 'package:staffhub_mobile/features/helpdesk/models/ticket.dart';
import 'package:staffhub_mobile/features/helpdesk/new_ticket_notifier.dart';
import 'package:staffhub_mobile/features/helpdesk/ui/ticket_chips.dart';
import 'package:staffhub_mobile/l10n/gen/app_localizations.dart';

/// Raises a helpdesk ticket, with an optional file.
class NewTicketScreen extends ConsumerStatefulWidget {
  const new({super.key});

  @override
  ConsumerState<NewTicketScreen> createState() => _NewTicketState();
}

class _NewTicketState extends ConsumerState<NewTicketScreen> {
  Future<void> _pickFile() async {
    final file = await ref.read(filePickerServiceProvider).pick();
    if (file == null || !mounted) return;
    ref.read(newTicketProvider.notifier).setFile(file);
  }

  Future<void> _submit() async {
    final l10n = AppLocalizations.of(context);
    final messenger = ScaffoldMessenger.of(context);
    final router = GoRouter.of(context);
    final result = await ref.read(newTicketProvider.notifier).submit();
    if (result == null || !mounted) return;
    final reference = result.ticket.reference;
    final failure = result.attachmentFailure;
    unawaited(router.pushReplacement(Routes.ticketPath(result.ticket.id)));
    messenger
      ..hideCurrentSnackBar()
      ..showSnackBar(
        SnackBar(
          content: Text(
            failure == null
                ? l10n.newTicketRaised(reference)
                : l10n.newTicketRaisedFileFailed(
                    reference,
                    failureMessage(failure, l10n),
                  ),
          ),
        ),
      );
  }

  @override
  Widget build(BuildContext context) {
    final l10n = AppLocalizations.of(context);
    final form = ref.watch(newTicketProvider);
    final notifier = ref.read(newTicketProvider.notifier);
    final failure = form.submit.failure;
    final file = form.file;
    return Scaffold(
      appBar: AppBar(title: Text(l10n.newTicketTitle)),
      body: ListView(
        padding: EdgeInsets.all(context.tokens.gutterNarrow),
        children: [
          _CategoryField(
            value: form.categoryId,
            onChanged: notifier.setCategory,
          ),
          const SizedBox(height: 16),
          DropdownButtonFormField<TicketPriority>(
            initialValue: form.priority,
            isExpanded: true,
            decoration: InputDecoration(
              labelText: l10n.newTicketPriority,
              helperText: l10n.newTicketPriorityHelp,
              helperMaxLines: 3,
            ),
            items: [
              for (final priority in TicketPriority.values)
                DropdownMenuItem(
                  value: priority,
                  child: Text(ticketPriorityLabel(priority, l10n)),
                ),
            ],
            onChanged: (priority) {
              if (priority != null) notifier.setPriority(priority);
            },
          ),
          const SizedBox(height: 16),
          TextField(
            maxLength: maxTicketSubjectLength,
            decoration: InputDecoration(labelText: l10n.newTicketSubject),
            onChanged: notifier.setSubject,
          ),
          const SizedBox(height: 8),
          TextField(
            maxLength: maxTicketDescriptionLength,
            minLines: 4,
            maxLines: 10,
            decoration: InputDecoration(
              labelText: l10n.newTicketDescription,
              alignLabelWithHint: true,
            ),
            onChanged: notifier.setDescription,
          ),
          const SizedBox(height: 8),
          if (file == null)
            Align(
              alignment: AlignmentDirectional.centerStart,
              child: OutlinedButton.icon(
                onPressed: form.submit.submitting
                    ? null
                    : () => unawaited(_pickFile()),
                icon: const Icon(Icons.attach_file),
                label: Text(l10n.ticketAddFile),
              ),
            )
          else
            ListTile(
              contentPadding: EdgeInsets.zero,
              leading: const Icon(Icons.insert_drive_file_outlined),
              title: Text(file.name),
              subtitle: Text(formatFileSize(file.sizeBytes, l10n)),
              trailing: TextButton(
                onPressed: form.submit.submitting
                    ? null
                    : () => notifier.setFile(null),
                child: Text(l10n.newTicketRemoveFile),
              ),
            ),
          const SizedBox(height: 16),
          FilledButton(
            onPressed: form.canSubmit ? () => unawaited(_submit()) : null,
            child: Text(l10n.newTicketSubmit),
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

class _CategoryField extends ConsumerWidget {
  const new({required this.value, required this.onChanged});

  final String? value;
  final ValueChanged<String> onChanged;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final l10n = AppLocalizations.of(context);
    final categories = ref.watch(ticketCategoriesProvider);
    if (categories case AsyncError()) {
      return Row(
        children: [
          Expanded(child: Text(l10n.newTicketCategoriesFailed)),
          TextButton(
            onPressed: () => ref.invalidate(ticketCategoriesProvider),
            child: Text(l10n.actionTryAgain),
          ),
        ],
      );
    }
    return DropdownButtonFormField<String>(
      initialValue: value,
      isExpanded: true,
      decoration: InputDecoration(labelText: l10n.newTicketCategory),
      items: [
        for (final category in categories.value ?? const <TicketCategory>[])
          DropdownMenuItem(value: category.id, child: Text(category.name)),
      ],
      onChanged: (id) {
        if (id != null) onChanged(id);
      },
    );
  }
}
