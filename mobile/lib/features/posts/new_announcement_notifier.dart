import 'package:flutter/foundation.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:staffhub_mobile/core/result/result.dart';
import 'package:staffhub_mobile/core/state/submit_state.dart';
import 'package:staffhub_mobile/features/home/home_notifier.dart';
import 'package:staffhub_mobile/features/posts/data/post_admin_repository.dart';
import 'package:staffhub_mobile/features/posts/feed_notifier.dart';

/// The longest title the API accepts.
const maxAnnouncementTitleLength = 200;

/// The longest summary the API accepts.
const maxAnnouncementSummaryLength = 500;

/// What the new-announcement form holds.
@immutable
class NewAnnouncementState {
  const new({
    this.title = '',
    this.summary = '',
    this.bodyMd = '',
    this.departmentId,
    this.isPinned = false,
    this.requiresAck = false,
    this.submit = SubmitState.idle,
  });

  final String title;
  final String summary;
  final String bodyMd;

  /// Who sees it: one department, or everyone when null.
  final String? departmentId;
  final bool isPinned;
  final bool requiresAck;
  final SubmitState submit;

  bool get canSubmit => title.trim().isNotEmpty && !submit.submitting;
}

/// The new-announcement form and its one publish.
class NewAnnouncementNotifier extends Notifier<NewAnnouncementState> {
  @override
  NewAnnouncementState build() => const NewAnnouncementState();

  NewAnnouncementState _with({
    String? title,
    String? summary,
    String? bodyMd,
    Object? departmentId = _keep,
    bool? isPinned,
    bool? requiresAck,
    SubmitState? submit,
  }) => NewAnnouncementState(
    title: title ?? state.title,
    summary: summary ?? state.summary,
    bodyMd: bodyMd ?? state.bodyMd,
    departmentId: departmentId == _keep
        ? state.departmentId
        : departmentId as String?,
    isPinned: isPinned ?? state.isPinned,
    requiresAck: requiresAck ?? state.requiresAck,
    submit: submit ?? state.submit,
  );

  void setTitle(String value) => state = _with(title: value);

  void setSummary(String value) => state = _with(summary: value);

  void setBody(String value) => state = _with(bodyMd: value);

  void setDepartment(String? id) => state = _with(departmentId: id);

  void setPinned({required bool value}) => state = _with(isPinned: value);

  void setRequiresAck({required bool value}) =>
      state = _with(requiresAck: value);

  /// Saves and publishes the announcement, once. Answers what happened, or
  /// null when nothing was saved (a second call while one runs, or the
  /// draft was refused, which [NewAnnouncementState.submit] then holds).
  Future<AnnouncementOutcome?> submit() async {
    final form = state;
    if (!form.canSubmit) return null;
    state = _with(submit: SubmitState.sending);
    String? text(String value) => value.trim().isEmpty ? null : value.trim();
    final result = await ref
        .read(postAdminRepositoryProvider)
        .publishAnnouncement(
          title: form.title.trim(),
          summary: text(form.summary),
          bodyMd: text(form.bodyMd),
          departmentId: form.departmentId,
          isPinned: form.isPinned,
          requiresAck: form.requiresAck,
        );
    if (!ref.mounted) return null;
    switch (result) {
      case Err(:final failure):
        state = _with(submit: SubmitState(failure: failure));
        return null;
      case Ok(:final value):
        state = _with(submit: SubmitState.sent);
        ref
          ..invalidate(feedProvider)
          ..invalidate(homeNotifierProvider);
        return value;
    }
  }
}

const Object _keep = Object();

final NotifierProvider<NewAnnouncementNotifier, NewAnnouncementState>
newAnnouncementProvider =
    NotifierProvider.autoDispose<NewAnnouncementNotifier, NewAnnouncementState>(
      NewAnnouncementNotifier.new,
    );
