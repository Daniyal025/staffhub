import 'dart:async';

import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:material_ui/material_ui.dart';
import 'package:staffhub_mobile/core/l10n/failure_message.dart';
import 'package:staffhub_mobile/core/result/failure.dart';
import 'package:staffhub_mobile/core/theme/staffhub_tokens.dart';
import 'package:staffhub_mobile/core/widgets/async_body.dart';
import 'package:staffhub_mobile/features/auth/auth_controller.dart';
import 'package:staffhub_mobile/l10n/gen/app_localizations.dart';

/// How long a restore may take before the start screen explains the wait.
const wakingAfter = Duration(seconds: 3);

/// Whether the current restore has taken longer than [wakingAfter].
class StartNotifier extends Notifier<bool> {
  @override
  bool build() {
    final restoring = ref.watch(
      authControllerProvider.select((state) => state is AuthRestoring),
    );
    if (!restoring) return false;
    final timer = Timer(wakingAfter, () => state = true);
    ref.onDispose(timer.cancel);
    return false;
  }
}

final NotifierProvider<StartNotifier, bool> startNotifierProvider =
    NotifierProvider.autoDispose<StartNotifier, bool>(StartNotifier.new);

/// Shown while the app looks for a stored session.
class StartScreen extends ConsumerWidget {
  const new({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final auth = ref.watch(authControllerProvider);
    final waking = ref.watch(startNotifierProvider);
    final l10n = AppLocalizations.of(context);
    return Scaffold(
      body: SafeArea(
        child: switch (auth) {
          AuthUnreachable() => ErrorPanel(
            message: failureMessage(const NetworkFailure(), l10n),
            onRetry: () =>
                unawaited(ref.read(authControllerProvider.notifier).restore()),
          ),
          _ => waking ? const _WakingPanel() : const LoadingPanel(),
        },
      ),
    );
  }
}

class _WakingPanel extends StatelessWidget {
  const new();

  @override
  Widget build(BuildContext context) {
    final l10n = AppLocalizations.of(context);
    final text = Theme.of(context).textTheme;
    return Center(
      child: SingleChildScrollView(
        padding: EdgeInsets.all(context.tokens.spacePanel),
        child: Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            const CircularProgressIndicator(),
            const SizedBox(height: 24),
            Text(l10n.startWakingTitle, style: text.titleLarge),
            const SizedBox(height: 8),
            Text(l10n.startWakingBody, textAlign: TextAlign.center),
          ],
        ),
      ),
    );
  }
}
