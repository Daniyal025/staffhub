import 'dart:async';

import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import 'package:material_ui/material_ui.dart';
import 'package:staffhub_mobile/app/routes.dart';
import 'package:staffhub_mobile/core/config/app_config.dart';
import 'package:staffhub_mobile/core/l10n/failure_message.dart';
import 'package:staffhub_mobile/core/theme/staffhub_tokens.dart';
import 'package:staffhub_mobile/core/widgets/async_body.dart';
import 'package:staffhub_mobile/features/demo/bot_check/bot_check_view.dart';
import 'package:staffhub_mobile/features/demo/bot_check/bridge_message.dart';
import 'package:staffhub_mobile/features/demo/ui/demo_notifier.dart';
import 'package:staffhub_mobile/l10n/gen/app_localizations.dart';

/// Starts a demo workspace behind the bot check.
class DemoScreen extends ConsumerWidget {
  const new({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final l10n = AppLocalizations.of(context);
    final state = ref.watch(demoNotifierProvider);
    final failure = state.failure;
    return Scaffold(
      appBar: AppBar(
        leading: BackButton(onPressed: () => context.go(Routes.welcome)),
        title: Text(l10n.actionTryDemo),
      ),
      body: SafeArea(
        child: Padding(
          padding: EdgeInsets.all(context.tokens.spacePanel),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              Text(l10n.demoIntro),
              const SizedBox(height: 16),
              Expanded(
                child: switch (state) {
                  DemoState(creating: true) => _Creating(l10n.demoCreating),
                  _ when failure != null => ErrorPanel(
                    message: failureMessage(failure, l10n),
                    onRetry: ref.read(demoNotifierProvider.notifier).retry,
                  ),
                  _ => _BotCheck(key: ValueKey(state.attempt)),
                },
              ),
            ],
          ),
        ),
      ),
    );
  }
}

class _BotCheck extends ConsumerWidget {
  const new({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final notifier = ref.read(demoNotifierProvider.notifier);
    return ref.watch(botCheckViewBuilderProvider)(
      pageUrl: botCheckPageUrl(
        ref.watch(appConfigProvider),
        appOrigin: appOrigin,
      ),
      onToken: (token) => unawaited(notifier.start(token)),
      onFailed: notifier.botCheckFailed,
    );
  }
}

class _Creating extends StatelessWidget {
  const new(this.message);

  final String message;

  @override
  Widget build(BuildContext context) => Center(
    child: Semantics(
      liveRegion: true,
      child: Column(
        mainAxisSize: MainAxisSize.min,
        children: [
          const CircularProgressIndicator(),
          const SizedBox(height: 16),
          Text(message, textAlign: TextAlign.center),
        ],
      ),
    ),
  );
}
