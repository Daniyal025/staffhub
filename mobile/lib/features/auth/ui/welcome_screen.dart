import 'dart:async';

import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import 'package:material_ui/material_ui.dart';
import 'package:staffhub_mobile/app/routes.dart';
import 'package:staffhub_mobile/core/config/app_config.dart';
import 'package:staffhub_mobile/core/config/product.dart';
import 'package:staffhub_mobile/core/platform/launcher.dart';
import 'package:staffhub_mobile/core/theme/staffhub_tokens.dart';
import 'package:staffhub_mobile/features/auth/ui/session_ended_banner.dart';
import 'package:staffhub_mobile/l10n/gen/app_localizations.dart';

/// The first screen for someone who has never signed in on this device.
class WelcomeScreen extends ConsumerWidget {
  const new({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final l10n = AppLocalizations.of(context);
    final text = Theme.of(context).textTheme;
    final demoOnly = ref.watch(appConfigProvider).demoOnly;
    return Scaffold(
      body: SafeArea(
        child: Center(
          child: SingleChildScrollView(
            padding: EdgeInsets.all(context.tokens.spacePanel),
            child: ConstrainedBox(
              constraints: const BoxConstraints(maxWidth: 420),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.stretch,
                children: [
                  const SessionEndedBanner(),
                  Text(
                    productName,
                    style: text.headlineLarge,
                    textAlign: TextAlign.center,
                  ),
                  const SizedBox(height: 12),
                  Text(l10n.welcomeTagline, textAlign: TextAlign.center),
                  const SizedBox(height: 40),
                  if (demoOnly)
                    FilledButton(
                      onPressed: () => context.go(Routes.demo),
                      child: Text(l10n.actionTryDemo),
                    )
                  else ...[
                    FilledButton(
                      onPressed: () => context.go(Routes.workspace),
                      child: Text(l10n.actionEnterWorkspace),
                    ),
                    const SizedBox(height: 12),
                    OutlinedButton(
                      onPressed: () => unawaited(_openPortal(ref, '/signup')),
                      child: Text(l10n.actionCreateWorkspace),
                    ),
                    const SizedBox(height: 12),
                    TextButton(
                      onPressed: () => context.go(Routes.demo),
                      child: Text(l10n.actionTryDemo),
                    ),
                  ],
                  const SizedBox(height: 24),
                  TextButton(
                    onPressed: () => unawaited(_openPortal(ref, '/privacy')),
                    child: Text(l10n.actionPrivacy),
                  ),
                ],
              ),
            ),
          ),
        ),
      ),
    );
  }

  Future<void> _openPortal(WidgetRef ref, String path) async {
    final portal = ref.read(appConfigProvider).portalUrl;
    await ref.read(launcherProvider).open(portal.resolve(path));
  }
}
