import 'package:flutter/foundation.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:staffhub_mobile/core/platform/file_picker_service.dart';
import 'package:staffhub_mobile/core/result/failure.dart';
import 'package:staffhub_mobile/core/result/result.dart';
import 'package:staffhub_mobile/core/state/submit_state.dart';
import 'package:staffhub_mobile/features/helpdesk/data/helpdesk_repository.dart';
import 'package:staffhub_mobile/features/helpdesk/models/ticket.dart';
import 'package:staffhub_mobile/features/helpdesk/tickets_notifier.dart';

/// The longest subject the API accepts.
const maxTicketSubjectLength = 200;

/// The longest description the API accepts.
const maxTicketDescriptionLength = 5000;

/// What the new-ticket form holds.
@immutable
class NewTicketState {
  const new({
    this.categoryId,
    this.priority = TicketPriority.medium,
    this.subject = '',
    this.description = '',
    this.file,
    this.submit = SubmitState.idle,
  });

  final String? categoryId;
  final TicketPriority priority;
  final String subject;
  final String description;
  final PickedFile? file;
  final SubmitState submit;

  /// Whether the form has what it needs and is not already sending.
  bool get canSubmit =>
      categoryId != null &&
      subject.trim().isNotEmpty &&
      description.trim().isNotEmpty &&
      !submit.submitting;
}

/// A raised ticket, and why its file did not upload, if it did not.
@immutable
class NewTicketResult {
  const new({required this.ticket, this.attachmentFailure});

  final Ticket ticket;
  final Failure? attachmentFailure;
}

/// The new-ticket form: its fields and the one submit.
class NewTicketNotifier extends Notifier<NewTicketState> {
  @override
  NewTicketState build() => const NewTicketState();

  NewTicketState _with({
    String? categoryId,
    TicketPriority? priority,
    String? subject,
    String? description,
    PickedFile? file,
    bool clearFile = false,
    SubmitState? submit,
  }) => NewTicketState(
    categoryId: categoryId ?? state.categoryId,
    priority: priority ?? state.priority,
    subject: subject ?? state.subject,
    description: description ?? state.description,
    file: clearFile ? null : file ?? state.file,
    submit: submit ?? state.submit,
  );

  void setCategory(String id) => state = _with(categoryId: id);

  void setPriority(TicketPriority value) => state = _with(priority: value);

  void setSubject(String value) => state = _with(subject: value);

  void setDescription(String value) => state = _with(description: value);

  void setFile(PickedFile? file) =>
      state = _with(file: file, clearFile: file == null);

  /// Raises the ticket, then uploads the file when one is chosen. The ticket
  /// stands even when the upload fails. Answers null when nothing was
  /// raised: a second call while one runs, or the ticket was refused.
  Future<NewTicketResult?> submit() async {
    final form = state;
    if (!form.canSubmit) return null;
    state = _with(submit: SubmitState.sending);
    final helpdesk = ref.read(helpdeskRepositoryProvider);
    final created = await helpdesk.create(
      categoryId: form.categoryId!,
      priority: form.priority,
      subject: form.subject.trim(),
      description: form.description.trim(),
    );
    if (!ref.mounted) return null;
    final Ticket ticket;
    switch (created) {
      case Err(:final failure):
        state = _with(submit: SubmitState(failure: failure));
        return null;
      case Ok(:final value):
        ticket = value;
    }
    ref.read(ticketChangesProvider.notifier).bump();
    final file = form.file;
    final uploaded = file == null
        ? null
        : await helpdesk.addAttachment(ticket.id, file);
    if (ref.mounted) state = _with(submit: SubmitState.sent);
    return NewTicketResult(
      ticket: ticket,
      attachmentFailure: switch (uploaded) {
        Err(:final failure) => failure,
        _ => null,
      },
    );
  }
}

final NotifierProvider<NewTicketNotifier, NewTicketState> newTicketProvider =
    NotifierProvider.autoDispose<NewTicketNotifier, NewTicketState>(
      NewTicketNotifier.new,
    );

/// The categories a ticket can be raised in.
final FutureProvider<List<TicketCategory>> ticketCategoriesProvider =
    FutureProvider.autoDispose<List<TicketCategory>>((ref) async {
      return switch (await ref.read(helpdeskRepositoryProvider).categories()) {
        Ok(:final value) => value,
        Err(:final Failure failure) => throw failure,
      };
    });
