import 'package:flutter/foundation.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_riverpod/misc.dart' show AsyncNotifierProviderFamily;
import 'package:staffhub_mobile/core/config/app_config.dart';
import 'package:staffhub_mobile/core/platform/download_uri.dart';
import 'package:staffhub_mobile/core/platform/file_picker_service.dart';
import 'package:staffhub_mobile/core/platform/launcher.dart';
import 'package:staffhub_mobile/core/result/failure.dart';
import 'package:staffhub_mobile/core/result/result.dart';
import 'package:staffhub_mobile/core/state/submit_state.dart';
import 'package:staffhub_mobile/features/auth/auth_controller.dart';
import 'package:staffhub_mobile/features/helpdesk/data/helpdesk_repository.dart';
import 'package:staffhub_mobile/features/helpdesk/models/ticket.dart';
import 'package:staffhub_mobile/features/helpdesk/tickets_notifier.dart';

/// A ticket with its comments, timeline and files, and whether an action on
/// it is being sent.
@immutable
class TicketView {
  const new({
    required this.ticket,
    required this.comments,
    required this.events,
    required this.attachments,
    this.action = SubmitState.idle,
  });

  final Ticket ticket;
  final List<TicketComment> comments;
  final List<TicketEvent> events;
  final List<TicketAttachment> attachments;
  final SubmitState action;

  TicketView copyWith({
    Ticket? ticket,
    List<TicketComment>? comments,
    List<TicketEvent>? events,
    List<TicketAttachment>? attachments,
    SubmitState? action,
  }) => TicketView(
    ticket: ticket ?? this.ticket,
    comments: comments ?? this.comments,
    events: events ?? this.events,
    attachments: attachments ?? this.attachments,
    action: action ?? this.action,
  );
}

T _value<T>(Result<T, Failure> result) => switch (result) {
  Ok(:final value) => value,
  Err(:final failure) => throw failure,
};

/// One ticket, with the actions this person may take on it.
class TicketNotifier extends AsyncNotifier<TicketView> {
  new(this.id);

  final String id;

  HelpdeskRepository get _helpdesk => ref.read(helpdeskRepositoryProvider);

  @override
  Future<TicketView> build() async {
    ref.watch(sessionKeyProvider);
    final (ticket, comments, events, attachments) = await (
      _helpdesk.ticket(id),
      _helpdesk.comments(id),
      _helpdesk.events(id),
      _helpdesk.attachments(id),
    ).wait;
    return TicketView(
      ticket: _value(ticket),
      comments: _value(comments),
      events: _value(events),
      attachments: _value(attachments),
    );
  }

  /// Adds a comment; [internal] makes it a note only admins see.
  /// Answers with why it failed, or null.
  Future<Failure?> comment(String body, {bool internal = false}) => _act(
    () => _helpdesk.addComment(id, body, internal: internal),
    (view, comment) => view.copyWith(comments: [...view.comments, comment]),
  );

  Future<Failure?> reopen() => _act(
    () => _helpdesk.reopen(id),
    (view, ticket) => view.copyWith(ticket: ticket),
  );

  Future<Failure?> close() => _act(
    () => _helpdesk.close(id),
    (view, ticket) => view.copyWith(ticket: ticket),
  );

  /// Rates the ticket, 1 (poor) to 5 (excellent).
  Future<Failure?> rate(int rating) => _act(
    () => _helpdesk.rate(id, rating),
    (view, ticket) => view.copyWith(ticket: ticket),
  );

  /// Changes the ticket's status, priority or assignee (admins); see
  /// [HelpdeskRepository.update].
  Future<Failure?> manage({
    TicketStatus? status,
    TicketPriority? priority,
    Object? assigneeId = unchanged,
  }) => _act(
    () => _helpdesk.update(
      id,
      status: status,
      priority: priority,
      assigneeId: assigneeId,
    ),
    (view, ticket) => view.copyWith(ticket: ticket),
  );

  /// Uploads [file] and lists it.
  Future<Failure?> attach(PickedFile file) => _act(
    () => _helpdesk.addAttachment(id, file),
    (view, attachment) =>
        view.copyWith(attachments: [...view.attachments, attachment]),
  );

  /// Opens attachment [attachmentId] with a fresh link: links last only a
  /// few minutes, so the list is fetched again first.
  Future<Failure?> openAttachment(String attachmentId) async {
    final result = await _helpdesk.attachments(id);
    if (!ref.mounted) return null;
    switch (result) {
      case Err(:final failure):
        return failure;
      case Ok(:final value):
        if (state.value case final view?) {
          state = AsyncData(view.copyWith(attachments: value));
        }
        final fresh = value.where((file) => file.id == attachmentId);
        if (fresh.isEmpty) {
          return const ApiFailure(status: 404, code: 'NOT_FOUND');
        }
        final uri = attachmentUri(
          fresh.first.downloadUrl,
          ref.read(appConfigProvider).apiUrl,
        );
        await ref.read(launcherProvider).open(uri);
        return null;
    }
  }

  /// Sends [send] once at a time, takes its answer with [take], then
  /// reloads the ticket and its timeline, which the action moved on.
  Future<Failure?> _act<T>(
    Future<Result<T, Failure>> Function() send,
    TicketView Function(TicketView view, T value) take,
  ) async {
    final current = state.value;
    if (current == null || current.action.submitting) return null;
    state = AsyncData(current.copyWith(action: SubmitState.sending));
    final result = await send();
    if (!ref.mounted) return null;
    final failure = switch (result) {
      Ok(:final value) => () {
        state = AsyncData(take(state.value ?? current, value));
        return null;
      }(),
      Err(:final failure) => failure,
    };
    await _reload();
    if (!ref.mounted) return null;
    state = AsyncData(
      (state.value ?? current).copyWith(action: SubmitState.idle),
    );
    if (failure == null) ref.read(ticketChangesProvider.notifier).bump();
    return failure;
  }

  Future<void> _reload() async {
    final (ticket, events) = await (
      _helpdesk.ticket(id),
      _helpdesk.events(id),
    ).wait;
    if (!ref.mounted) return;
    final view = state.value;
    if (view == null) return;
    state = AsyncData(
      view.copyWith(
        ticket: switch (ticket) {
          Ok(:final value) => value,
          Err() => null,
        },
        events: switch (events) {
          Ok(:final value) => value,
          Err() => null,
        },
      ),
    );
  }
}

final AsyncNotifierProviderFamily<TicketNotifier, TicketView, String>
ticketProvider = AsyncNotifierProvider.autoDispose
    .family<TicketNotifier, TicketView, String>(TicketNotifier.new);
