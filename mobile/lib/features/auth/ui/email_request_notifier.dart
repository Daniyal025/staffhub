import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:staffhub_mobile/core/result/failure.dart';
import 'package:staffhub_mobile/core/result/result.dart';
import 'package:staffhub_mobile/core/state/submit_state.dart';

/// Sends one "email me" request for a sheet: a workspace list or a
/// set-password link.
class EmailRequestNotifier extends Notifier<SubmitState> {
  @override
  SubmitState build() => SubmitState.idle;

  /// Runs [send] once; a second call while it runs does nothing.
  Future<void> send(Future<Result<void, Failure>> Function() send) async {
    if (state.submitting) return;
    state = SubmitState.sending;
    final result = await send();
    if (!ref.mounted) return;
    state = switch (result) {
      Ok() => SubmitState.sent,
      Err(:final failure) => SubmitState(failure: failure),
    };
  }
}

final NotifierProvider<EmailRequestNotifier, SubmitState> emailRequestProvider =
    NotifierProvider.autoDispose<EmailRequestNotifier, SubmitState>(
      EmailRequestNotifier.new,
    );
