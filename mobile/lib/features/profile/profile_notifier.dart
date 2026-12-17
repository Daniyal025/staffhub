import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:staffhub_mobile/core/api/session_end_reason.dart';
import 'package:staffhub_mobile/core/result/failure.dart';
import 'package:staffhub_mobile/core/result/result.dart';
import 'package:staffhub_mobile/core/state/submit_state.dart';
import 'package:staffhub_mobile/features/auth/auth_controller.dart';
import 'package:staffhub_mobile/features/auth/data/account_repository.dart';
import 'package:staffhub_mobile/features/auth/data/session_repository.dart';
import 'package:staffhub_mobile/features/demo/data/persona_repository.dart';

/// The profile screen's account actions: persona switch and sign-out
/// everywhere. Its state is the action in flight, if any.
class ProfileNotifier extends Notifier<SubmitState> {
  @override
  SubmitState build() => SubmitState.idle;

  /// Becomes [persona] in this demo. Every signed-in provider watches the
  /// session key, so the whole app refetches as the new person.
  Future<Failure?> switchPersona(DemoPersona persona) async {
    final auth = ref.read(authControllerProvider);
    if (auth is! AuthSignedIn || state.submitting) return null;
    state = SubmitState.sending;
    final result = await ref
        .read(personaRepositoryProvider)
        .switchTo(persona, workspaceSlug: auth.session.workspaceSlug);
    if (!ref.mounted) return null;
    switch (result) {
      case Ok(:final value):
        final session = await ref
            .read(sessionRepositoryProvider)
            .adoptSession(
              user: value.session.user,
              tokens: value.tokens,
              workspaceSlug: value.session.workspaceSlug,
              isDemo: true,
            );
        if (!ref.mounted) return null;
        ref.read(authControllerProvider.notifier).adopt(session);
        state = SubmitState.idle;
        return null;
      case Err(:final failure):
        state = SubmitState.idle;
        return failure;
    }
  }

  /// Ends every session of this person. Returns the failure, if any.
  Future<Failure?> signOutEverywhere() async {
    if (state.submitting) return null;
    state = SubmitState.sending;
    final result = await ref
        .read(authControllerProvider.notifier)
        .signOutEverywhere();
    if (!ref.mounted) return null;
    state = SubmitState.idle;
    return switch (result) {
      Ok() => null,
      Err(:final failure) => failure,
    };
  }
}

final NotifierProvider<ProfileNotifier, SubmitState> profileNotifierProvider =
    NotifierProvider.autoDispose<ProfileNotifier, SubmitState>(
      ProfileNotifier.new,
    );

/// The delete-account dialog: sends the password, ends the session on 204.
class DeleteAccountNotifier extends Notifier<SubmitState> {
  @override
  SubmitState build() => SubmitState.idle;

  Future<void> delete(String password) async {
    if (state.submitting) return;
    state = SubmitState.sending;
    final result = await ref
        .read(accountRepositoryProvider)
        .deleteAccount(password);
    if (!ref.mounted) return;
    switch (result) {
      case Ok():
        state = SubmitState.sent;
        ref
            .read(authControllerProvider.notifier)
            .sessionEnded(SessionEndReason.deleted);
      case Err(:final failure):
        state = SubmitState(failure: failure);
    }
  }
}

final NotifierProvider<DeleteAccountNotifier, SubmitState>
deleteAccountProvider =
    NotifierProvider.autoDispose<DeleteAccountNotifier, SubmitState>(
      DeleteAccountNotifier.new,
    );
