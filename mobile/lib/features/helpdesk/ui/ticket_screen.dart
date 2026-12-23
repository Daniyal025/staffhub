import 'dart:async';

import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:material_ui/material_ui.dart';
import 'package:staffhub_mobile/core/formatting/dates.dart';
import 'package:staffhub_mobile/core/formatting/file_size.dart';
import 'package:staffhub_mobile/core/l10n/failure_message.dart';
import 'package:staffhub_mobile/core/platform/file_picker_service.dart';
import 'package:staffhub_mobile/core/result/failure.dart';
import 'package:staffhub_mobile/core/theme/staffhub_tokens.dart';
import 'package:staffhub_mobile/core/widgets/async_body.dart';
import 'package:staffhub_mobile/features/helpdesk/models/ticket.dart';
import 'package:staffhub_mobile/features/helpdesk/ticket_notifier.dart';
import 'package:staffhub_mobile/features/helpdesk/ui/rating_row.dart';
import 'package:staffhub_mobile/features/helpdesk/ui/ticket_admin_panel.dart';
import 'package:staffhub_mobile/features/helpdesk/ui/ticket_chips.dart';
import 'package:staffhub_mobile/features/helpdesk/ui/ticket_timeline.dart';
import 'package:staffhub_mobile/l10n/gen/app_localizations.dart';

/// The longest comment the API accepts.
const maxCommentLength = 5000;

/// Runs [action] and, when it fails, says why in a snack bar.
Future<void> runTicketAction(
  BuildContext context,
  Future<Failure?> action,
) async {
  final messenger = ScaffoldMessenger.of(context);
  final l10n = AppLocalizations.of(context);
  final failure = await action;
  if (failure == null) return;
  messenger
    ..hideCurrentSnackBar()
    ..showSnackBar(SnackBar(content: Text(failureMessage(failure, l10n))));
}

/// One ticket: what was asked, its files, its story, and what can be done.
class TicketScreen extends ConsumerWidget {
  const new({required this.ticketId, super.key});

  final String ticketId;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final l10n = AppLocalizations.of(context);
    final provider = ticketProvider(ticketId);
    final value = ref.watch(provider);
    return Scaffold(
      appBar: AppBar(
        title: Text(value.value?.ticket.reference ?? l10n.ticketTitle),
      ),
      body: AsyncBody<TicketView>(
        value: value,
        onRetry: () => ref.invalidate(provider),
        data: (view) => RefreshIndicator(
          onRefresh: () => ref.refresh(provider.future),
          child: _Details(view),
        ),
      ),
    );
  }
}

class _Details extends ConsumerWidget {
  const new(this.view);

  final TicketView view;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final l10n = AppLocalizations.of(context);
    final ticket = view.ticket;
    final notifier = ref.read(ticketProvider(ticket.id).notifier);
    final busy = view.action.submitting;
    final rating = ticket.satisfaction;
    return ListView(
      padding: EdgeInsets.all(context.tokens.gutterNarrow),
      children: [
        _Header(ticket),
        if (ticket.canManage) ...[
          const SizedBox(height: 24),
          _Heading(l10n.ticketManage),
          const SizedBox(height: 12),
          TicketAdminPanel(ticket),
        ],
        if (ticket.description case final description?) ...[
          const SizedBox(height: 24),
          _Heading(l10n.ticketDescription),
          const SizedBox(height: 8),
          Text(description),
        ],
        if (view.attachments.isNotEmpty) ...[
          const SizedBox(height: 24),
          _Heading(l10n.ticketAttachments),
          for (final file in view.attachments)
            ListTile(
              contentPadding: EdgeInsets.zero,
              leading: const Icon(Icons.attach_file),
              title: Text(file.fileName),
              subtitle: Text(formatFileSize(file.sizeBytes, l10n)),
              onTap: () => unawaited(
                runTicketAction(context, notifier.openAttachment(file.id)),
              ),
            ),
        ],
        if (ticket.canReopen || ticket.canClose) ...[
          const SizedBox(height: 16),
          OverflowBar(
            spacing: 8,
            overflowSpacing: 8,
            children: [
              if (ticket.canReopen)
                OutlinedButton(
                  onPressed: busy
                      ? null
                      : () => unawaited(
                          runTicketAction(context, notifier.reopen()),
                        ),
                  child: Text(l10n.ticketReopen),
                ),
              if (ticket.canClose)
                OutlinedButton(
                  onPressed: busy
                      ? null
                      : () => unawaited(
                          runTicketAction(context, notifier.close()),
                        ),
                  child: Text(l10n.ticketClose),
                ),
            ],
          ),
        ],
        if (rating != null) ...[
          const SizedBox(height: 16),
          Text(l10n.ticketRated(rating)),
        ] else if (ticket.canRate) ...[
          const SizedBox(height: 16),
          RatingRow(
            busy: busy,
            onRate: (stars) =>
                unawaited(runTicketAction(context, notifier.rate(stars))),
          ),
        ],
        const SizedBox(height: 24),
        _Heading(l10n.ticketActivity),
        TicketTimeline(comments: view.comments, events: view.events),
        if (ticket.canComment) ...[
          const SizedBox(height: 8),
          _CommentBox(
            ticketId: ticket.id,
            busy: busy,
            canWriteInternal: ticket.canManage,
          ),
          Align(
            alignment: AlignmentDirectional.centerStart,
            child: OutlinedButton.icon(
              onPressed: busy
                  ? null
                  : () => unawaited(_attach(context, ref, ticket.id)),
              icon: const Icon(Icons.attach_file),
              label: Text(l10n.ticketAddFile),
            ),
          ),
        ],
        const SizedBox(height: 24),
      ],
    );
  }
}

/// Asks for a file and uploads it to ticket [ticketId].
Future<void> _attach(
  BuildContext context,
  WidgetRef ref,
  String ticketId,
) async {
  final file = await ref.read(filePickerServiceProvider).pick();
  if (file == null || !context.mounted) return;
  await runTicketAction(
    context,
    ref.read(ticketProvider(ticketId).notifier).attach(file),
  );
}

class _Heading extends StatelessWidget {
  const new(this.text);

  final String text;

  @override
  Widget build(BuildContext context) => Semantics(
    container: true,
    header: true,
    child: Text(text, style: Theme.of(context).textTheme.titleMedium),
  );
}

class _Header extends StatelessWidget {
  const new(this.ticket);

  final Ticket ticket;

  @override
  Widget build(BuildContext context) {
    final l10n = AppLocalizations.of(context);
    final text = Theme.of(context).textTheme;
    final muted = text.bodyMedium?.copyWith(color: context.tokens.inkMuted);
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Semantics(
          container: true,
          header: true,
          child: Text(ticket.subject, style: text.titleLarge),
        ),
        const SizedBox(height: 8),
        TicketChips(ticket),
        const SizedBox(height: 8),
        Text(ticket.category.name, style: muted),
        Text(
          l10n.ticketDue(formatDate(ticket.dueAt, l10n.localeName)),
          style: muted,
        ),
        Text(switch (ticket.assignee) {
          final assignee? => l10n.ticketAssignee(assignee.fullName),
          null => l10n.ticketNotAssigned,
        }, style: muted),
      ],
    );
  }
}

class _CommentBox extends ConsumerStatefulWidget {
  const new({
    required this.ticketId,
    required this.busy,
    required this.canWriteInternal,
  });

  final String ticketId;
  final bool busy;

  /// Whether this person may write internal notes (admins).
  final bool canWriteInternal;

  @override
  ConsumerState<_CommentBox> createState() => _CommentBoxState();
}

class _CommentBoxState extends ConsumerState<_CommentBox> {
  final _body = TextEditingController();
  bool _internal = false;

  @override
  void initState() {
    super.initState();
    _body.addListener(() => setState(() {}));
  }

  @override
  void dispose() {
    _body.dispose();
    super.dispose();
  }

  Future<void> _send() async {
    final messenger = ScaffoldMessenger.of(context);
    final l10n = AppLocalizations.of(context);
    final failure = await ref
        .read(ticketProvider(widget.ticketId).notifier)
        .comment(_body.text, internal: _internal);
    if (!mounted) return;
    if (failure == null) {
      _body.clear();
      return;
    }
    messenger
      ..hideCurrentSnackBar()
      ..showSnackBar(SnackBar(content: Text(failureMessage(failure, l10n))));
  }

  @override
  Widget build(BuildContext context) {
    final l10n = AppLocalizations.of(context);
    final canSend = !widget.busy && _body.text.trim().isNotEmpty;
    return Column(
      crossAxisAlignment: CrossAxisAlignment.end,
      children: [
        if (widget.canWriteInternal)
          SwitchListTile(
            contentPadding: EdgeInsets.zero,
            title: Text(l10n.ticketInternalNote),
            subtitle: Text(l10n.ticketInternalHelp),
            value: _internal,
            onChanged: (value) => setState(() => _internal = value),
          ),
        TextField(
          controller: _body,
          maxLength: maxCommentLength,
          minLines: 1,
          maxLines: 5,
          decoration: InputDecoration(labelText: l10n.ticketCommentLabel),
        ),
        FilledButton(
          onPressed: canSend ? () => unawaited(_send()) : null,
          child: Text(l10n.ticketCommentSend),
        ),
      ],
    );
  }
}
