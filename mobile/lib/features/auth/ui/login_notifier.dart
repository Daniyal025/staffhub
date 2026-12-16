import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:staffhub_mobile/core/result/result.dart';
import 'package:staffhub_mobile/core/state/submit_state.dart';
import 'package:staffhub_mobile/core/storage/workspace_prefs.dart';
import 'package:staffhub_mobile/features/auth/auth_controller.dart';
import 'package:staffhub_mobile/features/auth/data/workspace_repository.dart';

/// Signs in to the remembered workspace. A second tap while one sign-in is
/// in flight does nothing.
class LoginNotifier extends Notifier<SubmitState> {
  @override
  SubmitState build() => SubmitState.idle;

  /// Signs in; success moves the whole app to the signed-in state.
  Future<void> signIn({
    required RememberedWorkspace workspace,
    required String email,
    required String password,
  }) async {
    if (state.submitting) return;
    state = SubmitState.sending;
    final result = await ref
        .read(authControllerProvider.notifier)
        .signIn(workspace: workspace, email: email.trim(), password: password);
    if (!ref.mounted) return;
    state = switch (result) {
      Ok() => SubmitState.sent,
      Err(:final failure) => SubmitState(failure: failure),
    };
  }

  /// Forgets the remembered workspace so another can be entered.
  Future<void> changeWorkspace() async {
    await ref.read(workspacePrefsProvider).clear();
    ref.invalidate(rememberedWorkspaceProvider);
  }
}

final NotifierProvider<LoginNotifier, SubmitState> loginNotifierProvider =
    NotifierProvider.autoDispose<LoginNotifier, SubmitState>(LoginNotifier.new);
